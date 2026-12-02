/*
Oracle Cloud (OCI) Free Tier / Always Free 自动抢机脚本
适用场景：新加坡 (ap-singapore-1) 等热门区域 Always Free 实例缺货自动重试创建
支持机型：VM.Standard.A1.Flex (ARM Always Free 2C12G；试用/老号可自配 4C24G)、VM.Standard.E2.1.Micro (AMD 1/8C 1G，最多 2 台)
依赖说明：纯 Node.js 内置模块实现（https / http / tls / crypto / fs / zlib），无需 npm install
cron: 1,11,21,31,41,51 * * * *
const $ = new Env('Oracle Free Tier 抢机');
*/

const https = require('https');
const http = require('http');
const tls = require('tls');
const fs = require('fs');
const zlib = require('zlib');
const crypto = require('crypto');

let sendNotify = null;
try {
  ({ sendNotify } = require('./sendNotify'));
} catch (_) {
  // 非青龙环境或未配置通知模块时忽略
}

const env = process.env;

const DEFAULT_REGION = 'ap-singapore-1';
const DEFAULT_OS = 'Canonical Ubuntu';
const DEFAULT_SHAPE = 'VM.Standard.A1.Flex';
const IS_PAYG =
  /^(payg|paygo|paid|sub|subscription)$/i.test((env.OCI_TIER || '').trim()) ||
  isTrue(env.OCI_PAID);
// 2026年6月起：纯免费号 A1.Flex 免费池为 2C12G (1500 OCPU小时)；升级 PAYG 订阅号保留 4C24G (3000 OCPU小时)
const DEFAULT_OCPUS = IS_PAYG ? 4 : 2;
const DEFAULT_MEMORY_GB = IS_PAYG ? 24 : 12;
const DEFAULT_BOOT_VOLUME_GB = 50;
const ALL_PRESET_A1_BOOT_VOLUME_GB = 100;
const MIN_OCI_BOOT_VOLUME_GB = 47;
const DEFAULT_SWAP_MB = 2048;

const ALWAYS_FREE_A1_MAX_OCPUS = IS_PAYG ? 4 : 2;
const ALWAYS_FREE_A1_MAX_MEMORY_GB = IS_PAYG ? 24 : 12;
const ALWAYS_FREE_E2_MAX_INSTANCES = 2;
const ALWAYS_FREE_STORAGE_GB = 200;
const OCI_SUBDOMAIN_SERVICES = new Set(['limits']);

const PRESET = (env.OCI_PRESET || '').trim().toLowerCase();
const IS_MICRO2_PRESET = PRESET === 'micro2' || PRESET === 'low2' || PRESET === 'mini2';
const IS_ALL_PRESET = PRESET === 'all' || PRESET === 'both';

const TERMINATING_OR_GONE_STATES = new Set(['TERMINATING', 'TERMINATED']);

const ACTIVE_STATES = new Set([
  'MOVING',
  'PROVISIONING',
  'STARTING',
  'RUNNING',
  'STOPPING',
  'STOPPED',
  'CREATING_IMAGE',
]);

const settings = {
  preset: PRESET,
  region: (env.OCI_REGION || DEFAULT_REGION).trim(),
  realmDomain: (env.OCI_REALM_DOMAIN || 'oraclecloud.com').trim(),
  compartmentId: (env.OCI_COMPARTMENT_ID || '').trim(),
  displayName: (env.OCI_DISPLAY_NAME || 'oci-free-sg').trim(),
  availabilityDomain: (env.OCI_AVAILABILITY_DOMAIN || '').trim(),
  subnetId: (env.OCI_SUBNET_ID || '').trim(),
  imageId: (env.OCI_IMAGE_ID || '').trim(),
  os: (env.OCI_OS || DEFAULT_OS).trim(),
  osVersion: (env.OCI_OS_VERSION || '').trim(),
  imageFilter: (env.OCI_IMAGE_FILTER || '').trim(),
  imagePreferMinimal: normalizeTriState(
    env.OCI_IMAGE_PREFER_MINIMAL,
    IS_MICRO2_PRESET ? 'true' : 'auto',
  ),
  initOpt: normalizeTriState(env.OCI_INIT_OPT, 'auto'),
  swapMb: Math.max(0, toInt(env.OCI_SWAP_MB, DEFAULT_SWAP_MB)),
  enableBbr: env.OCI_ENABLE_BBR === undefined ? true : isTrue(env.OCI_ENABLE_BBR),
  customUserData: (env.OCI_USER_DATA || '').trim(),
  explicitBootVolumeGb: parseOptionalPositiveInt(env.OCI_BOOT_VOLUME_SIZE_GB),
  a1BootVolumeGb: parseOptionalPositiveInt(env.OCI_A1_BOOT_VOLUME_GB),
  e2BootVolumeGb: parseOptionalPositiveInt(env.OCI_E2_BOOT_VOLUME_GB),
  strictFreeQuota: env.OCI_STRICT_FREE_QUOTA === undefined ? true : isTrue(env.OCI_STRICT_FREE_QUOTA),
  assignPublicIp: env.OCI_ASSIGN_PUBLIC_IP === undefined ? true : isTrue(env.OCI_ASSIGN_PUBLIC_IP),
  autoCreateVcn: env.OCI_AUTO_CREATE_VCN === undefined ? true : isTrue(env.OCI_AUTO_CREATE_VCN),
  targetCount: Math.max(
    1,
    toInt(env.OCI_TARGET_COUNT, IS_ALL_PRESET ? 3 : IS_MICRO2_PRESET ? 2 : 1),
  ),
  stopIfExists: env.OCI_STOP_IF_EXISTS === undefined ? true : isTrue(env.OCI_STOP_IF_EXISTS),
  loop: env.OCI_LOOP === undefined ? true : isTrue(env.OCI_LOOP),
  // OCI CreateInstance 为租户级限流：实测间隔 70-90s 会触发 429，130s 以上才稳定返回库存结果
  intervalMinSeconds: Math.max(5, toInt(env.OCI_INTERVAL_MIN_SECONDS, 135)),
  intervalMaxSeconds: Math.max(5, toInt(env.OCI_INTERVAL_MAX_SECONDS, 155)),
  rateLimitWaitSeconds: Math.max(30, toInt(env.OCI_RATE_LIMIT_WAIT_SECONDS, 120)),
  maxRunMinutes: Math.max(0, toInt(env.OCI_MAX_RUN_MINUTES, 9)),
  maxAttempts: Math.max(0, toInt(env.OCI_MAX_ATTEMPTS, 0)),
  timeoutMs: Math.max(5000, toInt(env.OCI_TIMEOUT_MS, 30000)),
  dryRun: isTrue(env.OCI_DRY_RUN),
  listResources: isTrue(env.OCI_LIST_RESOURCES),
  notifyEnabled: env.OCI_NOTIFY === undefined ? true : isTrue(env.OCI_NOTIFY),
  proxyUrl: (env.OCI_PROXY || '').trim(),
};

let resolvedRegion = settings.region;

if (settings.intervalMaxSeconds < settings.intervalMinSeconds) {
  settings.intervalMaxSeconds = settings.intervalMinSeconds;
}

main().catch(async (error) => {
  log(`❌ [致命错误] ${error.message}`);
  if (settings.notifyEnabled && !settings.dryRun && !settings.listResources) {
    await pushNotify('Oracle 抢机脚本异常终止', `区域：${resolvedRegion}\n原因：${error.message}`);
  }
  process.exitCode = 1;
});

async function main() {
  const auth = loadOciAuth();
  resolvedRegion = auth.region;
  const compartmentId = settings.compartmentId || auth.tenancyId;
  const shapes = parseShapesConfig();

  log(
    `🚀 [启动] Oracle Cloud 抢机 | 区域=${auth.region} | 账号=${IS_PAYG ? 'PAYG订阅 (A1免费4C/24G)' : 'Free Tier (A1免费2C/12G)'} | 指纹=${auth.fingerprint}`,
  );
  log(
    `📋 [目标] ${settings.preset ? `预设=${settings.preset} | ` : ''}机型=${shapes.map(formatShapePlan).join(' -> ')} | 目标数量=${settings.targetCount} | 严格免费守卫=${settings.strictFreeQuota} | 名称=${settings.displayName} | Minimal策略=${settings.imagePreferMinimal}`,
  );

  const ads = await resolveAvailabilityDomains(auth, compartmentId);
  if (!ads.length) {
    throw new Error(`区域 ${auth.region} 下未找到任何可用域 (Availability Domain)`);
  }
  log(`🌏 [可用域] ${ads.join(', ')}`);

  await printServiceLimitsSummary(auth);

  const instances = await listInstances(auth, compartmentId);
  const activeInstances = instances.filter((item) => ACTIVE_STATES.has(item.lifecycleState));
  const storageInfo = await getUsedStorageInfo(auth, compartmentId, ads, activeInstances);
  printExistingSummary(activeInstances, storageInfo);
  warnIfExceedsAlwaysFree(shapes, activeInstances, storageInfo);

  if (settings.listResources) {
    await printDiagnosticResources(auth, compartmentId, shapes);
    return;
  }

  const sshPublicKey = loadSshPublicKey();

  if (settings.stopIfExists && hasReachedTarget(activeInstances, shapes)) {
    log(`✅ [完成] 当前已存在满足条件的实例（目标数 ${settings.targetCount}），跳过本次抢机`);
    return;
  }

  const initialChecks = shapes.map((spec) => ({
    spec,
    check: evaluateCandidateEligibility(spec, activeInstances, storageInfo.totalGb),
  }));
  const initialEligible = initialChecks.filter((item) => item.check.eligible);
  if (settings.strictFreeQuota && !initialEligible.length) {
    const allComputeFull = initialChecks.every((item) => item.check.reason === 'compute_limit');
    if (allComputeFull) {
      log('✅ [完成] 当前账号下目标机型的免费计算额度已全部占满，无需继续抢机');
      return;
    }
    throw new Error(
      `免费存储空间不足 ${MIN_OCI_BOOT_VOLUME_GB} GB（当前已用 ${storageInfo.totalGb}/${ALWAYS_FREE_STORAGE_GB} GB），为防止超额扣费已停止；请清理孤立启动卷或设 OCI_STRICT_FREE_QUOTA=false`,
    );
  }

  const subnetId = await resolveSubnetId(auth, compartmentId);
  log(`🌐 [网络] 使用子网 ${subnetId} (分配公网IP=${settings.assignPublicIp})`);

  const imageCache = new Map();
  for (const spec of shapes) {
    const specKey = formatShapeSpec(spec);
    const img = await resolveImageForShape(auth, compartmentId, spec);
    imageCache.set(specKey, img);
    const initScript = resolveUserDataForSpec(spec);
    log(
      `💿 [镜像] ${specKey} -> ${img.displayName} (${img.id})${initScript ? ' | 已开启低配初始化优化' : ''}`,
    );
  }

  if (settings.dryRun) {
    for (const { spec, check } of initialChecks) {
      if (!check.eligible) {
        log(`⏭️ [试运行-校验] ${formatShapeSpec(spec)} 将被跳过：${check.detail}`);
      } else if (check.shrunkFrom) {
        log(
          `🔧 [试运行-存储调整] ${formatShapeSpec(spec)} 拟建 ${check.shrunkFrom} GB 超出剩余免费存储，将自动缩容为 ${check.effectiveBootGb} GB`,
        );
      } else {
        log(`✅ [试运行-校验] ${formatShapeSpec(spec)} 可创建，启动卷 ${check.effectiveBootGb} GB`);
      }
    }
    const previewItem = initialEligible[0] || initialChecks[0];
    const previewKey = formatShapeSpec(previewItem.spec);
    const samplePayload = buildLaunchPayload({
      compartmentId,
      availabilityDomain: ads[0],
      subnetId,
      sshPublicKey,
      spec: previewItem.spec,
      imageId: imageCache.get(previewKey).id,
      displayName: buildInstanceName(activeInstances),
      bootVolumeSizeGb: previewItem.check.effectiveBootGb,
    });
    log(`🧪 [试运行] 配置校验通过，示例请求体：\n${JSON.stringify(samplePayload, null, 2)}`);
    if (samplePayload.metadata?.user_data) {
      const decoded = Buffer.from(samplePayload.metadata.user_data, 'base64').toString('utf8');
      log(`🧰 [试运行-首启优化脚本]\n${decoded}`);
    }
    return;
  }

  await runGrabLoop({
    auth,
    compartmentId,
    ads,
    shapes,
    subnetId,
    sshPublicKey,
    imageCache,
    initialActive: activeInstances,
    initialStorageGb: storageInfo.totalGb,
  });
}

async function runGrabLoop({
  auth,
  compartmentId,
  ads,
  shapes,
  subnetId,
  sshPublicKey,
  imageCache,
  initialActive,
  initialStorageGb,
}) {
  const startTime = Date.now();
  const maxRunMs = settings.maxRunMinutes > 0 ? settings.maxRunMinutes * 60 * 1000 : 0;
  const disabledShapes = new Set();
  let attempt = 0;
  let pairCursor = 0;
  const triedPairs = new Set();
  let consecutiveRateLimits = 0;
  let learnedMinGapMs = 0; // 被 429 打回后学习到的最小安全创建间隔（仅本次运行生效）
  let lastLaunchAt = 0;
  let latestActive = Array.isArray(initialActive) ? [...initialActive] : [];
  let latestStorageGb = Number(initialStorageGb || 0);

  while (true) {
    if (settings.maxAttempts > 0 && attempt >= settings.maxAttempts) {
      log(`🛑 [结束] 已达到最大尝试次数 (${settings.maxAttempts})，退出`);
      return;
    }
    if (maxRunMs > 0 && Date.now() - startTime >= maxRunMs) {
      log(`⏱️ [结束] 已达到单次最长运行时间 (${settings.maxRunMinutes} 分钟)，等待下次 cron 调度`);
      return;
    }

    const candidates = [];
    const blockedChecks = [];
    for (const spec of shapes) {
      if (disabledShapes.has(formatShapeSpec(spec))) {
        continue;
      }
      const check = evaluateCandidateEligibility(spec, latestActive, latestStorageGb);
      if (check.eligible) {
        candidates.push({ spec, check });
      } else {
        blockedChecks.push({ spec, check });
      }
    }

    if (!candidates.length) {
      if (
        settings.strictFreeQuota &&
        blockedChecks.length > 0 &&
        blockedChecks.every((item) => item.check.reason === 'compute_limit')
      ) {
        log('✅ [完成] 目标机型的免费计算额度已全部达标，停止抢机');
        return;
      }
      const storageBlocked = blockedChecks.find((item) => item.check.reason === 'storage_limit');
      if (storageBlocked) {
        throw new Error(storageBlocked.check.detail);
      }
      throw new Error('所有配置的目标机型均因配额上限或参数问题无法继续尝试');
    }

    const pairs = [];
    for (const ad of ads) {
      for (const candidate of candidates) {
        pairs.push({ ad, spec: candidate.spec });
      }
    }

    // 每完成一轮整圈后刷新一次现有实例与真实存储，避免多进程或上次超时成功导致重复创建或超储
    if (attempt > 0 && attempt % pairs.length === 0) {
      latestActive = (await listInstances(auth, compartmentId)).filter((item) =>
        ACTIVE_STATES.has(item.lifecycleState),
      );
      const refreshedStorage = await getUsedStorageInfo(auth, compartmentId, ads, latestActive);
      latestStorageGb = refreshedStorage.estimated
        ? Math.max(latestStorageGb, refreshedStorage.totalGb)
        : refreshedStorage.totalGb;
      if (settings.stopIfExists && hasReachedTarget(latestActive, shapes)) {
        log('✅ [完成] 检测到目标实例已存在，停止抢机');
        return;
      }
    }

    const index = pairCursor % pairs.length;
    pairCursor += 1;
    const { ad, spec } = pairs[index];
    const specLabel = formatShapeSpec(spec);
    const launchCheck = evaluateCandidateEligibility(spec, latestActive, latestStorageGb);
    if (!launchCheck.eligible) {
      continue;
    }

    if (launchCheck.shrunkFrom) {
      log(
        `📉 [自动缩容] 当前已用存储 ${latestStorageGb}/${ALWAYS_FREE_STORAGE_GB} GB，将 ${specLabel} 启动卷由 ${launchCheck.shrunkFrom} GB 调整为 ${launchCheck.effectiveBootGb} GB`,
      );
    }

    attempt += 1;
    triedPairs.add(`${ad}|${specLabel}`);
    const image = imageCache.get(specLabel);
    const instanceName = buildInstanceName(latestActive);
    const payload = buildLaunchPayload({
      compartmentId,
      availabilityDomain: ad,
      subnetId,
      sshPublicKey,
      spec,
      imageId: image.id,
      displayName: instanceName,
      bootVolumeSizeGb: launchCheck.effectiveBootGb,
    });

    const launchAt = Date.now();
    const sinceLastLaunchMs = lastLaunchAt > 0 ? launchAt - lastLaunchAt : 0;
    lastLaunchAt = launchAt;
    const gapText = sinceLastLaunchMs > 0 ? ` | 距上次创建 ${Math.round(sinceLastLaunchMs / 1000)}s` : '';
    log(
      `🔄 [尝试 #${attempt}] AD=${ad} | 机型=${specLabel} | 磁盘=${launchCheck.effectiveBootGb}G | 名称=${instanceName}${gapText}`,
    );

    let hitRateLimit = false;

    try {
      const created = await ociJson(auth, 'iaas', 'POST', '/20160918/instances', payload);
      consecutiveRateLimits = 0;
      log(`🎉 [成功] 实例已创建！OCID=${created.id} | 状态=${created.lifecycleState}`);
      latestActive.push(created);
      latestStorageGb += launchCheck.effectiveBootGb;

      const ipInfo = await waitForInstancePublicIp(auth, compartmentId, created.id);
      const sshUser = inferSshUser(image.displayName);
      const matchedNow = countMatchedInstances(latestActive, shapes);
      const progressTitle =
        settings.targetCount > 1
          ? `🎉 Oracle 抢机成功 (${matchedNow}/${settings.targetCount})`
          : '🎉 Oracle Free Tier 抢机成功！';
      const successLines = [
        `区域：${auth.region}`,
        `可用域：${ad}`,
        `名称：${created.displayName || instanceName}`,
        `机型：${specLabel}`,
        `启动卷：${launchCheck.effectiveBootGb} GB（已用存储约 ${latestStorageGb}/${ALWAYS_FREE_STORAGE_GB} GB）`,
        `系统：${image.displayName}`,
        `进度：${matchedNow}/${settings.targetCount}`,
        `OCID：${created.id}`,
        ipInfo.publicIp ? `公网IP：${ipInfo.publicIp}` : '公网IP：暂未分配成功，请稍后在控制台查看',
        ipInfo.privateIp ? `私网IP：${ipInfo.privateIp}` : '',
        ipInfo.publicIp ? `SSH连接：ssh ${sshUser}@${ipInfo.publicIp}` : '',
      ].filter(Boolean);

      log(`📌 [实例信息]\n${successLines.join('\n')}`);
      if (settings.notifyEnabled) {
        await pushNotify(progressTitle, successLines.join('\n'));
      }

      const remainingFreeCheck =
        settings.strictFreeQuota &&
        shapes.every((s) => {
          if (disabledShapes.has(formatShapeSpec(s))) return true;
          const c = evaluateCandidateEligibility(s, latestActive, latestStorageGb);
          return !c.eligible && c.reason === 'compute_limit';
        });

      if (!settings.stopIfExists || hasReachedTarget(latestActive, shapes) || remainingFreeCheck) {
        log(`✅ [完成] 已达成目标 (${matchedNow}/${settings.targetCount})，停止抢机`);
        return;
      }

      log(`🔄 [继续] 当前已获取 ${matchedNow}/${settings.targetCount} 台，间隔冷却后继续抢下一台...`);
    } catch (error) {
      const action = classifyLaunchError(error);
      if (action === 'capacity') {
        consecutiveRateLimits = 0;
        log(`⏳ [库存不足] ${specLabel} @ ${ad}: ${error.message}`);
      } else if (action === 'rate_limit') {
        hitRateLimit = true;
        consecutiveRateLimits += 1;
        if (sinceLastLaunchMs > 0) {
          // 429 说明当前间隔仍不够：在失败间隔上再加 60s 作为本次运行的最小创建间隔
          const raisedGapMs = Math.min(300000, sinceLastLaunchMs + 60000);
          if (raisedGapMs > learnedMinGapMs) {
            learnedMinGapMs = raisedGapMs;
            log(
              `📐 [限流学习] 间隔 ${Math.round(sinceLastLaunchMs / 1000)}s 触发 429，本次运行最小创建间隔提升至 ${Math.round(learnedMinGapMs / 1000)}s`,
            );
          }
        }
        if (pairs.length > 1 && consecutiveRateLimits === 1) {
          // 首次限流后保留当前目标，避免始终把长退避后的首个窗口让给前一个机型（相位锁定）
          pairCursor -= 1;
          log(`⚠️ [触发限流 429] ${specLabel} @ ${ad}: ${error.message}，退避后将重试当前目标`);
        } else {
          log(`⚠️ [触发限流 429] ${specLabel} @ ${ad}: ${error.message}，将退避等待并轮换下一目标`);
        }
      } else if (action === 'transient') {
        consecutiveRateLimits = 0;
        log(`⚠️ [临时错误] ${error.status || ''} ${error.code || ''}: ${error.message}`);
      } else if (action === 'shape_limit') {
        consecutiveRateLimits = 0;
        log(`🚫 [机型受限/跳过] ${specLabel}: ${error.code || error.status} - ${error.message}`);
        disabledShapes.add(specLabel);
        if (shapes.every((s) => disabledShapes.has(formatShapeSpec(s)))) {
          throw new Error('所有配置的目标机型均因配额上限或参数问题无法继续尝试');
        }
      } else {
        throw error;
      }
    }

    if (
      !settings.loop &&
      pairs.every((p) => triedPairs.has(`${p.ad}|${formatShapeSpec(p.spec)}`))
    ) {
      log('ℹ️ [结束] OCI_LOOP=false，所有目标单次扫描完成');
      return;
    }

    const baseRateWait = settings.rateLimitWaitSeconds + Math.min(180, Math.max(0, consecutiveRateLimits - 1) * 30);
    let waitSec = hitRateLimit
      ? baseRateWait + randomInt(5, 25)
      : randomInt(settings.intervalMinSeconds, settings.intervalMaxSeconds);

    const learnedGapSec = Math.ceil(learnedMinGapMs / 1000);
    if (learnedGapSec > waitSec) {
      waitSec = learnedGapSec;
    }

    if (maxRunMs > 0 && Date.now() - startTime + waitSec * 1000 >= maxRunMs) {
      log(`⏱️ [结束] 剩余运行时间不足下一次等待 (${waitSec}s)，提前结束以配合 cron`);
      return;
    }

    log(`💤 [等待] ${waitSec} 秒后尝试下一目标...`);
    await sleep(waitSec * 1000);
  }
}

function classifyLaunchError(error) {
  const status = Number(error?.status || 0);
  const code = String(error?.code || '');
  const message = String(error?.message || '').toLowerCase();

  if (status === 429 || code === 'TooManyRequests') {
    return 'rate_limit';
  }
  if (
    message.includes('out of host capacity') ||
    message.includes('out of capacity') ||
    message.includes('insufficient capacity') ||
    (status === 500 && message.includes('capacity'))
  ) {
    return 'capacity';
  }
  if (
    status === 502 ||
    status === 503 ||
    status === 504 ||
    status === 0 ||
    message.includes('timeout') ||
    message.includes('econnreset') ||
    message.includes('etimedout') ||
    message.includes('socket hang up')
  ) {
    return 'transient';
  }
  if (
    code === 'LimitExceeded' ||
    code === 'QuotaExceeded' ||
    message.includes('service limit') ||
    message.includes('reached your service limit')
  ) {
    return 'shape_limit';
  }
  return 'fatal';
}

function loadOciAuth() {
  const configFromFile = parseIniOciConfig(env.OCI_CONFIG || '');

  const tenancyId = (
    env.OCI_TENANCY_OCID ||
    env.OCI_TENANCY ||
    configFromFile.tenancy ||
    ''
  ).trim();
  const userId = (
    env.OCI_USER_OCID ||
    env.OCI_USER ||
    configFromFile.user ||
    ''
  ).trim();
  const region = (
    env.OCI_REGION ||
    configFromFile.region ||
    DEFAULT_REGION
  ).trim();
  const passphrase = env.OCI_KEY_PASSPHRASE || configFromFile.pass_phrase || '';
  const rawKey = env.OCI_PRIVATE_KEY || env.OCI_KEY_FILE || configFromFile.key_file || '';

  if (!tenancyId) {
    throw new Error('缺少 OCI_TENANCY_OCID（租户 OCID）');
  }
  if (!userId) {
    throw new Error('缺少 OCI_USER_OCID（用户 OCID）');
  }
  if (!rawKey) {
    throw new Error('缺少 OCI_PRIVATE_KEY 或 OCI_KEY_FILE（API 私钥 PEM 内容或文件路径）');
  }

  const privateKeyPem = normalizePrivateKeyPem(rawKey);
  const keyInput = passphrase ? { key: privateKeyPem, passphrase } : privateKeyPem;

  let computedFingerprint = '';
  try {
    computedFingerprint = computeKeyFingerprint(keyInput);
  } catch (err) {
    throw new Error(`API 私钥解析失败，请检查 PEM 格式或密码：${err.message}`);
  }

  const configuredFingerprint = (
    env.OCI_FINGERPRINT ||
    configFromFile.fingerprint ||
    ''
  )
    .trim()
    .toLowerCase();

  if (configuredFingerprint && configuredFingerprint !== computedFingerprint) {
    log(
      `⚠️ [提示] 配置的指纹 (${configuredFingerprint}) 与私钥计算值 (${computedFingerprint}) 不一致，请确认是否对应同一密钥`,
    );
  }

  return {
    tenancyId,
    userId,
    region,
    privateKeyPem,
    passphrase,
    keyInput,
    fingerprint: configuredFingerprint || computedFingerprint,
  };
}

function parseIniOciConfig(rawConfig) {
  const value = String(rawConfig || '').trim();
  if (!value) {
    return {};
  }

  let content = value;
  if (!value.includes('\n') && fs.existsSync(value)) {
    content = fs.readFileSync(value, 'utf8');
  } else {
    content = content.replace(/\\n/g, '\n');
  }

  const profile = (env.OCI_CONFIG_PROFILE || 'DEFAULT').trim();
  const result = {};
  let currentSection = '';

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) {
      continue;
    }
    const sectionMatch = line.match(/^\[(.+)\]$/);
    if (sectionMatch) {
      currentSection = sectionMatch[1].trim();
      continue;
    }
    if (currentSection && currentSection !== profile) {
      continue;
    }
    const eqIndex = line.indexOf('=');
    if (eqIndex > 0) {
      const k = line.slice(0, eqIndex).trim();
      const v = line.slice(eqIndex + 1).trim();
      result[k] = v;
    }
  }
  return result;
}

function normalizePrivateKeyPem(raw) {
  let text = String(raw || '').trim();
  if (!text) {
    throw new Error('私钥内容为空');
  }

  if (!text.includes('-----BEGIN') && !text.includes('\n') && fs.existsSync(text)) {
    text = fs.readFileSync(text, 'utf8').trim();
  }

  text = text.replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim();

  if (!text.includes('-----BEGIN')) {
    try {
      const decoded = Buffer.from(text.replace(/\s+/g, ''), 'base64').toString('utf8').trim();
      if (decoded.includes('-----BEGIN')) {
        text = decoded;
      }
    } catch (_) {
      // 忽略 base64 解码失败
    }
  }

  const pemMatch = text.match(/^(-----BEGIN [^-]+-----)([\s\S]+?)(-----END [^-]+-----)$/);
  if (pemMatch) {
    const header = pemMatch[1].trim();
    const middle = pemMatch[2].trim();
    const footer = pemMatch[3].trim();

    // 若保留有 Proc-Type / DEK-Info 等头信息，则保持原行结构，仅整理换行
    if (middle.includes('Proc-Type:') || middle.includes('DEK-Info:')) {
      return `${header}\n${middle}\n${footer}\n`;
    }

    const base64Body = middle.replace(/\s+/g, '');
    const wrapped = base64Body.match(/.{1,64}/g)?.join('\n') || base64Body;
    return `${header}\n${wrapped}\n${footer}\n`;
  }

  return `${text}\n`;
}

function computeKeyFingerprint(keyInput) {
  const pubKey = crypto.createPublicKey(keyInput);
  const der = pubKey.export({ type: 'spki', format: 'der' });
  const md5 = crypto.createHash('md5').update(der).digest('hex');
  return md5.match(/.{2}/g).join(':');
}

function loadSshPublicKey() {
  const raw = (env.OCI_SSH_PUBLIC_KEY || '').trim();
  if (!raw) {
    throw new Error(
      '缺少 OCI_SSH_PUBLIC_KEY（SSH 公钥字符串或 .pub 文件路径）。请先用 ssh-keygen -t ed25519 生成公钥并填入环境变量',
    );
  }
  if (!raw.includes(' ') && fs.existsSync(raw)) {
    return fs.readFileSync(raw, 'utf8').trim();
  }
  return raw;
}

function parseShapesConfig() {
  let rawList = (env.OCI_SHAPES || '').trim();
  if (!rawList && !(env.OCI_SHAPE || '').trim()) {
    if (IS_MICRO2_PRESET) {
      rawList = 'VM.Standard.E2.1.Micro';
    } else if (IS_ALL_PRESET) {
      rawList = `${DEFAULT_SHAPE}:${DEFAULT_OCPUS}:${DEFAULT_MEMORY_GB},VM.Standard.E2.1.Micro`;
    }
  }

  if (!rawList) {
    return [
      buildShapeSpec(
        (env.OCI_SHAPE || DEFAULT_SHAPE).trim(),
        toFloat(env.OCI_OCPUS, DEFAULT_OCPUS),
        toFloat(env.OCI_MEMORY_GB, DEFAULT_MEMORY_GB),
      ),
    ];
  }

  const specs = rawList
    .split(/[,\n]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      const parts = item.split(':').map((p) => p.trim());
      const shape = parts[0];
      const isFlex = shape.endsWith('.Flex');
      const ocpus = parts[1] ? toFloat(parts[1], DEFAULT_OCPUS) : DEFAULT_OCPUS;
      const memoryInGBs = parts[2] ? toFloat(parts[2], ocpus * 6) : Math.max(1, ocpus * 6);
      const explicitPartBoot =
        parts[3] !== undefined && parts[3] !== ''
          ? toInt(parts[3], 0)
          : !isFlex && parts.length === 2 && parts[1] !== ''
            ? toInt(parts[1], 0)
            : 0;
      return buildShapeSpec(shape, ocpus, memoryInGBs, explicitPartBoot);
    });

  if (!specs.length) {
    throw new Error('OCI_SHAPES 解析为空，请检查格式，例如 VM.Standard.A1.Flex:2:12,VM.Standard.E2.1.Micro');
  }
  return specs;
}

function resolveDefaultBootVolumeGb(shape) {
  if (shape === 'VM.Standard.A1.Flex') {
    if (settings.a1BootVolumeGb !== null) {
      return settings.a1BootVolumeGb;
    }
    if (settings.explicitBootVolumeGb !== null) {
      return settings.explicitBootVolumeGb;
    }
    return IS_ALL_PRESET ? ALL_PRESET_A1_BOOT_VOLUME_GB : DEFAULT_BOOT_VOLUME_GB;
  }
  if (shape === 'VM.Standard.E2.1.Micro') {
    if (settings.e2BootVolumeGb !== null) {
      return settings.e2BootVolumeGb;
    }
    if (settings.explicitBootVolumeGb !== null) {
      return settings.explicitBootVolumeGb;
    }
    return DEFAULT_BOOT_VOLUME_GB;
  }
  return settings.explicitBootVolumeGb !== null ? settings.explicitBootVolumeGb : DEFAULT_BOOT_VOLUME_GB;
}

function buildShapeSpec(shape, ocpus, memoryInGBs, explicitBootGb = 0) {
  const isFlex = shape.endsWith('.Flex');
  const bootVolumeSizeGb =
    explicitBootGb > 0 ? explicitBootGb : resolveDefaultBootVolumeGb(shape);
  return isFlex
    ? { shape, isFlex: true, ocpus, memoryInGBs, bootVolumeSizeGb }
    : { shape, isFlex: false, ocpus: null, memoryInGBs: null, bootVolumeSizeGb };
}

function formatShapeSpec(spec) {
  return spec.isFlex ? `${spec.shape} (${spec.ocpus}C/${spec.memoryInGBs}G)` : spec.shape;
}

function formatShapePlan(spec) {
  return spec.isFlex
    ? `${spec.shape} (${spec.ocpus}C/${spec.memoryInGBs}G, ${spec.bootVolumeSizeGb}G盘)`
    : `${spec.shape} (${spec.bootVolumeSizeGb}G盘)`;
}

async function resolveAvailabilityDomains(auth, compartmentId) {
  if (settings.availabilityDomain) {
    return settings.availabilityDomain
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const items = await ociJson(
    auth,
    'identity',
    'GET',
    `/20160918/availabilityDomains?compartmentId=${encodeURIComponent(compartmentId)}`,
  );
  return (items || []).map((ad) => ad.name).filter(Boolean);
}

async function listInstances(auth, compartmentId) {
  const items = await ociJson(
    auth,
    'iaas',
    'GET',
    `/20160918/instances?compartmentId=${encodeURIComponent(compartmentId)}&limit=100`,
  );
  return Array.isArray(items) ? items : [];
}

function summarizeAlwaysFreeUsage(activeInstances) {
  let a1Ocpus = 0;
  let a1Memory = 0;
  let e2Count = 0;

  for (const inst of activeInstances) {
    if (inst.shape === 'VM.Standard.A1.Flex') {
      a1Ocpus += Number(inst.shapeConfig?.ocpus || 0);
      a1Memory += Number(inst.shapeConfig?.memoryInGBs || 0);
    } else if (inst.shape === 'VM.Standard.E2.1.Micro') {
      e2Count += 1;
    }
  }

  return { a1Ocpus, a1Memory, e2Count };
}

async function getUsedStorageInfo(auth, compartmentId, ads, activeInstances) {
  try {
    const bootReqs = (ads || []).map((ad) =>
      ociJson(
        auth,
        'iaas',
        'GET',
        `/20160918/bootVolumes?availabilityDomain=${encodeURIComponent(ad)}&compartmentId=${encodeURIComponent(compartmentId)}&limit=100`,
      ),
    );
    const blockReq = ociJson(
      auth,
      'iaas',
      'GET',
      `/20160918/volumes?compartmentId=${encodeURIComponent(compartmentId)}&limit=100`,
    );
    const results = await Promise.all([...bootReqs, blockReq]);
    const blockRaw = results.pop() || [];
    const bootRaw = results.flat().filter(Boolean);

    const activeBoots = dedupeActiveVolumes(bootRaw);
    const activeBlocks = dedupeActiveVolumes(blockRaw);
    const bootGb = activeBoots.reduce((sum, v) => sum + Number(v.sizeInGBs || 0), 0);
    const blockGb = activeBlocks.reduce((sum, v) => sum + Number(v.sizeInGBs || 0), 0);

    return {
      bootGb,
      blockGb,
      totalGb: bootGb + blockGb,
      bootCount: activeBoots.length,
      blockCount: activeBlocks.length,
      estimated: false,
    };
  } catch (err) {
    const estGb = (activeInstances || []).length * DEFAULT_BOOT_VOLUME_GB;
    log(`ℹ️ [存储查询] 跳过真实卷查询，改用实例估算（${err.code || err.message}）`);
    return {
      bootGb: estGb,
      blockGb: 0,
      totalGb: estGb,
      bootCount: (activeInstances || []).length,
      blockCount: 0,
      estimated: true,
    };
  }
}

function dedupeActiveVolumes(items) {
  const seen = new Set();
  const active = [];
  for (const item of items || []) {
    if (!item || TERMINATING_OR_GONE_STATES.has(item.lifecycleState)) {
      continue;
    }
    if (item.id) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
    }
    active.push(item);
  }
  return active;
}

function printExistingSummary(activeInstances, storageInfo) {
  if (!activeInstances.length) {
    log('📦 [现有实例] 当前区间内暂无运行中/创建中的实例');
  } else {
    for (const inst of activeInstances) {
      const ocpus = inst.shapeConfig?.ocpus;
      const mem = inst.shapeConfig?.memoryInGBs;
      const specText = ocpus ? `${inst.shape} (${ocpus}C/${mem}G)` : inst.shape;
      log(`📦 [现有实例] ${inst.displayName} | ${specText} | ${inst.lifecycleState} | ${inst.availabilityDomain}`);
    }
  }

  const usage = summarizeAlwaysFreeUsage(activeInstances);
  log(
    `📊 [Always Free 参考已用] A1.Flex=${usage.a1Ocpus}/${ALWAYS_FREE_A1_MAX_OCPUS} OCPU, ${usage.a1Memory}/${ALWAYS_FREE_A1_MAX_MEMORY_GB} GB | E2.1.Micro=${usage.e2Count}/${ALWAYS_FREE_E2_MAX_INSTANCES} 台 | 存储=${storageInfo.totalGb}/${ALWAYS_FREE_STORAGE_GB} GB${storageInfo.estimated ? ' (估算)' : ` (启动卷 ${storageInfo.bootCount} 块=${storageInfo.bootGb}G + 块存储 ${storageInfo.blockCount} 块=${storageInfo.blockGb}G)`}`,
  );
  if (!storageInfo.estimated && storageInfo.bootCount > activeInstances.length) {
    log(
      `⚠️ [孤立存储提醒] 检测到启动卷数量 (${storageInfo.bootCount}) 多于当前实例数 (${activeInstances.length})，可能存在删机未删盘的残留启动卷，它们同样占用 200 GB 免费额度`,
    );
  }
}

async function printServiceLimitsSummary(auth) {
  try {
    const targetNames = [
      'standard-a1-core-count',
      'standard-a1-memory-count',
      'standard-e2-micro-core-count',
    ];
    const groups = await Promise.all(
      targetNames.map((name) =>
        ociJson(
          auth,
          'limits',
          'GET',
          `/20190729/limitValues?compartmentId=${encodeURIComponent(auth.tenancyId)}&serviceName=compute&name=${encodeURIComponent(name)}`,
        ),
      ),
    );
    const matched = groups.flat().filter(Boolean);
    if (!matched.length) {
      return;
    }
    const summary = matched
      .map((item) => {
        const scope = item.availabilityDomain ? `${item.name}@${item.availabilityDomain}` : item.name;
        return `${scope}=${item.value}`;
      })
      .join(' | ');
    log(`📏 [账号实际计算配额] ${summary}`);
  } catch (err) {
    log(`ℹ️ [配额查询] 跳过服务配额查询（${err.code || err.message}）`);
  }
}

function evaluateCandidateEligibility(spec, activeInstances, usedStorageGb) {
  const usage = summarizeAlwaysFreeUsage(activeInstances);
  const desiredBootGb = Number(spec.bootVolumeSizeGb || 0);

  if (!settings.strictFreeQuota) {
    return { eligible: true, effectiveBootGb: desiredBootGb, shrunkFrom: null };
  }

  if (spec.shape === 'VM.Standard.A1.Flex') {
    if (
      usage.a1Ocpus + spec.ocpus > ALWAYS_FREE_A1_MAX_OCPUS ||
      usage.a1Memory + spec.memoryInGBs > ALWAYS_FREE_A1_MAX_MEMORY_GB
    ) {
      return {
        eligible: false,
        reason: 'compute_limit',
        detail: `A1.Flex 已用 ${usage.a1Ocpus}C/${usage.a1Memory}G，再建 ${spec.ocpus}C/${spec.memoryInGBs}G 将超出免费上限 (${ALWAYS_FREE_A1_MAX_OCPUS}C/${ALWAYS_FREE_A1_MAX_MEMORY_GB}G)`,
      };
    }
  } else if (spec.shape === 'VM.Standard.E2.1.Micro') {
    if (usage.e2Count + 1 > ALWAYS_FREE_E2_MAX_INSTANCES) {
      return {
        eligible: false,
        reason: 'compute_limit',
        detail: `E2.1.Micro 已用 ${usage.e2Count}/${ALWAYS_FREE_E2_MAX_INSTANCES} 台免费上限`,
      };
    }
  }

  if (desiredBootGb > 0 && usedStorageGb + desiredBootGb > ALWAYS_FREE_STORAGE_GB) {
    const remainingStorageGb = Math.max(0, ALWAYS_FREE_STORAGE_GB - usedStorageGb);
    if (remainingStorageGb >= MIN_OCI_BOOT_VOLUME_GB) {
      return {
        eligible: true,
        effectiveBootGb: Math.floor(remainingStorageGb),
        shrunkFrom: desiredBootGb,
        remainingStorageGb: Math.floor(remainingStorageGb),
      };
    }
    return {
      eligible: false,
      reason: 'storage_limit',
      detail: `免费块存储已用 ${usedStorageGb}/${ALWAYS_FREE_STORAGE_GB} GB，仅剩 ${Math.floor(remainingStorageGb)} GB（不足最小启动卷 ${MIN_OCI_BOOT_VOLUME_GB} GB）`,
    };
  }

  return { eligible: true, effectiveBootGb: desiredBootGb, shrunkFrom: null };
}

function warnIfExceedsAlwaysFree(shapes, activeInstances, storageInfo) {
  const usage = summarizeAlwaysFreeUsage(activeInstances);
  const tierLabel = IS_PAYG ? 'PAYG 订阅免费池' : '2026 Always Free 免费池';
  const riskHint = IS_PAYG
    ? '升级订阅后超额部分会产生真实扣费，请确认是否已设置预算告警'
    : '若非试用期或已升级订阅，可能触发 LimitExceeded 或在试用期后停机/计费';
  const modeHint = settings.strictFreeQuota ? '（已启用严格免费守卫，将自动跳过/缩容以防超额）' : '';

  for (const spec of shapes) {
    if (spec.shape === 'VM.Standard.A1.Flex') {
      if (
        usage.a1Ocpus + spec.ocpus > ALWAYS_FREE_A1_MAX_OCPUS ||
        usage.a1Memory + spec.memoryInGBs > ALWAYS_FREE_A1_MAX_MEMORY_GB
      ) {
        log(
          `⚠️ [额度提示] ${formatShapeSpec(spec)} 叠加现有实例将超出 ${tierLabel} (${ALWAYS_FREE_A1_MAX_OCPUS}C/${ALWAYS_FREE_A1_MAX_MEMORY_GB}G)；${riskHint}${modeHint}`,
        );
      }
    } else if (spec.shape === 'VM.Standard.E2.1.Micro') {
      if (usage.e2Count + 1 > ALWAYS_FREE_E2_MAX_INSTANCES) {
        log(
          `⚠️ [额度提示] ${spec.shape} 叠加现有实例 (${usage.e2Count} 台) 将超出 Always Free 上限 (${ALWAYS_FREE_E2_MAX_INSTANCES} 台)；${riskHint}${modeHint}`,
        );
      }
    }

    if (spec.bootVolumeSizeGb > 0 && storageInfo.totalGb + spec.bootVolumeSizeGb > ALWAYS_FREE_STORAGE_GB) {
      log(
        `⚠️ [存储提示] 当前已占 ${storageInfo.totalGb} GB，叠加 ${formatShapeSpec(spec)} 拟配 ${spec.bootVolumeSizeGb} GB 将超出 ${ALWAYS_FREE_STORAGE_GB} GB 免费额度；${riskHint}${modeHint}`,
      );
    }
  }
}

function countMatchedInstances(activeInstances, targetShapes) {
  const targetShapeSet = new Set(targetShapes.map((s) => s.shape));
  return activeInstances.filter(
    (inst) =>
      targetShapeSet.has(inst.shape) &&
      (!settings.displayName || String(inst.displayName || '').startsWith(settings.displayName)),
  ).length;
}

function hasReachedTarget(activeInstances, targetShapes) {
  return countMatchedInstances(activeInstances, targetShapes) >= settings.targetCount;
}

async function resolveSubnetId(auth, compartmentId) {
  if (settings.subnetId) {
    return settings.subnetId;
  }

  const subnets = await ociJson(
    auth,
    'iaas',
    'GET',
    `/20160918/subnets?compartmentId=${encodeURIComponent(compartmentId)}&limit=100`,
  );

  if (Array.isArray(subnets) && subnets.length > 0) {
    const preferred = settings.assignPublicIp
      ? subnets.find((s) => !s.prohibitPublicIpOnVnic && s.lifecycleState === 'AVAILABLE') ||
        subnets.find((s) => !s.prohibitPublicIpOnVnic)
      : subnets.find((s) => s.lifecycleState === 'AVAILABLE') || subnets[0];

    if (!preferred) {
      throw new Error(
        '当前区间仅有私有子网（prohibitPublicIpOnVnic=true），无法分配公网 IP。请在控制台创建公有子网，或设置 OCI_SUBNET_ID / OCI_ASSIGN_PUBLIC_IP=false',
      );
    }
    return preferred.id;
  }

  if (!settings.autoCreateVcn) {
    throw new Error('未找到可用子网，请在 OCI 控制台创建 VCN/公有子网，或设置 OCI_SUBNET_ID / OCI_AUTO_CREATE_VCN=true');
  }

  return createDefaultPublicNetwork(auth, compartmentId);
}

async function createDefaultPublicNetwork(auth, compartmentId) {
  log('🛠️ [网络初始化] 未检测到已有子网，正在自动创建免费 VCN、互联网网关和公有子网...');

  const vcn = await ociJson(auth, 'iaas', 'POST', '/20160918/vcns', {
    compartmentId,
    cidrBlocks: ['10.0.0.0/16'],
    displayName: 'oci-free-vcn',
    dnsLabel: 'ocifreevcn',
  });
  log(`✅ [VCN] 已创建 ${vcn.id}`);

  const igw = await ociJson(auth, 'iaas', 'POST', '/20160918/internetGateways', {
    compartmentId,
    vcnId: vcn.id,
    isEnabled: true,
    displayName: 'oci-free-igw',
  });
  log(`✅ [IGW] 已创建互联网网关 ${igw.id}`);

  if (vcn.defaultRouteTableId) {
    await ociJson(auth, 'iaas', 'PUT', `/20160918/routeTables/${encodeURIComponent(vcn.defaultRouteTableId)}`, {
      routeRules: [
        {
          destination: '0.0.0.0/0',
          destinationType: 'CIDR_BLOCK',
          networkEntityId: igw.id,
        },
      ],
    });
    log('✅ [路由表] 已添加默认公网路由 0.0.0.0/0 -> IGW');
  }

  const subnet = await ociJson(auth, 'iaas', 'POST', '/20160918/subnets', {
    compartmentId,
    vcnId: vcn.id,
    cidrBlock: '10.0.0.0/24',
    displayName: 'oci-free-public-subnet',
    dnsLabel: 'freepub',
    prohibitPublicIpOnVnic: false,
    routeTableId: vcn.defaultRouteTableId,
  });
  log(`✅ [子网] 已创建公有子网 ${subnet.id}`);

  await sleep(2000);
  return subnet.id;
}

function isLowSpec(spec) {
  return spec.shape === 'VM.Standard.E2.1.Micro' || (spec.isFlex && spec.memoryInGBs <= 6);
}

function shouldPreferMinimal(spec) {
  if (settings.imagePreferMinimal === 'true') {
    return true;
  }
  if (settings.imagePreferMinimal === 'false') {
    return false;
  }
  return isLowSpec(spec);
}

function shouldRunInitOpt(spec) {
  if (settings.initOpt === 'true') {
    return true;
  }
  if (settings.initOpt === 'false') {
    return false;
  }
  return isLowSpec(spec);
}

async function resolveImageForShape(auth, compartmentId, spec) {
  if (settings.imageId) {
    return ociJson(auth, 'iaas', 'GET', `/20160918/images/${encodeURIComponent(settings.imageId)}`);
  }

  // 不在服务端传 operatingSystemVersion，避免 Minimal 版本（如 "24.04 Minimal"）被过滤掉
  const query = new URLSearchParams({
    compartmentId,
    operatingSystem: settings.os,
    shape: spec.shape,
    sortBy: 'TIMECREATED',
    sortOrder: 'DESC',
    limit: '100',
  });

  const images = await ociJson(auth, 'iaas', 'GET', `/20160918/images?${query.toString()}`);
  const candidates = (images || []).filter((img) => {
    const name = String(img.displayName || '');
    const osVer = String(img.operatingSystemVersion || '');
    if (/GPU/i.test(name)) {
      return false;
    }
    if (
      settings.osVersion &&
      !osVer.toLowerCase().startsWith(settings.osVersion.toLowerCase()) &&
      !name.toLowerCase().includes(settings.osVersion.toLowerCase())
    ) {
      return false;
    }
    if (settings.imageFilter && !name.toLowerCase().includes(settings.imageFilter.toLowerCase())) {
      return false;
    }
    return img.lifecycleState === 'AVAILABLE';
  });

  if (!candidates.length) {
    throw new Error(
      `未找到适配 ${spec.shape} 的镜像（OS=${settings.os}${settings.osVersion ? ` ${settings.osVersion}` : ''}），可尝试设置 OCI_IMAGE_ID`,
    );
  }

  const preferMinimal = shouldPreferMinimal(spec);
  const picked = preferMinimal
    ? candidates.find((img) => /Minimal/i.test(img.displayName || ''))
    : candidates.find((img) => !/Minimal/i.test(img.displayName || ''));
  return picked || candidates[0];
}

async function printDiagnosticResources(auth, compartmentId, shapes) {
  const subnets = await ociJson(
    auth,
    'iaas',
    'GET',
    `/20160918/subnets?compartmentId=${encodeURIComponent(compartmentId)}&limit=100`,
  );
  log(`🌐 [诊断-子网] 共 ${subnets.length} 个：`);
  for (const s of subnets) {
    log(`   - ${s.displayName} | ${s.id} | public=${!s.prohibitPublicIpOnVnic} | ${s.cidrBlock}`);
  }

  for (const spec of shapes) {
    const img = await resolveImageForShape(auth, compartmentId, spec);
    log(`💿 [诊断-推荐镜像] ${formatShapeSpec(spec)} -> ${img.displayName} (${img.id})`);
  }
}

function resolveUserDataForSpec(spec) {
  if (settings.customUserData) {
    let raw = settings.customUserData;
    if (!raw.includes('\n') && !raw.startsWith('#') && fs.existsSync(raw)) {
      raw = fs.readFileSync(raw, 'utf8');
    } else {
      raw = raw.replace(/\\n/g, '\n');
    }
    const compact = raw.replace(/\s+/g, '');
    const looksLikeBase64 =
      !raw.includes('\n') &&
      !raw.startsWith('#') &&
      compact.length >= 8 &&
      compact.length % 4 === 0 &&
      /^[A-Za-z0-9+/=]+$/.test(compact);
    return looksLikeBase64 ? compact : Buffer.from(raw, 'utf8').toString('base64');
  }

  if (!shouldRunInitOpt(spec)) {
    return '';
  }

  const lines = ['#!/bin/bash', 'set -u'];
  if (settings.swapMb > 0) {
    lines.push(
      `if [ ! -f /swapfile ] && ! swapon --show 2>/dev/null | grep -q '/swapfile'; then`,
      `  dd if=/dev/zero of=/swapfile bs=1M count=${settings.swapMb} status=none || true`,
      '  chmod 600 /swapfile || true',
      '  command -v chcon >/dev/null 2>&1 && chcon -t swapfile_t /swapfile >/dev/null 2>&1 || true',
      '  if mkswap /swapfile >/dev/null 2>&1 && swapon /swapfile >/dev/null 2>&1; then',
      `    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab`,
      '  else',
      '    rm -f /swapfile || true',
      '  fi',
      'fi',
    );
  }

  lines.push('mkdir -p /etc/sysctl.d');
  lines.push(': > /etc/sysctl.d/99-oci-opt.conf');
  if (settings.swapMb > 0) {
    lines.push("printf 'vm.swappiness=20\\nvm.vfs_cache_pressure=50\\n' >> /etc/sysctl.d/99-oci-opt.conf");
  }
  if (settings.enableBbr) {
    lines.push(
      'modprobe tcp_bbr >/dev/null 2>&1 || true',
      'mkdir -p /etc/modules-load.d',
      "echo 'tcp_bbr' > /etc/modules-load.d/99-oci-bbr.conf",
      "printf 'net.core.default_qdisc=fq\\nnet.ipv4.tcp_congestion_control=bbr\\n' >> /etc/sysctl.d/99-oci-opt.conf",
    );
  }
  lines.push('sysctl --system >/dev/null 2>&1 || true');
  lines.push(
    'mkdir -p /etc/systemd/journald.conf.d',
    "printf '[Journal]\\nSystemMaxUse=80M\\nRuntimeMaxUse=32M\\n' > /etc/systemd/journald.conf.d/99-oci-opt.conf",
    'systemctl restart systemd-journald >/dev/null 2>&1 || true',
  );

  return Buffer.from(`${lines.join('\n')}\n`, 'utf8').toString('base64');
}

function buildLaunchPayload({
  compartmentId,
  availabilityDomain,
  subnetId,
  sshPublicKey,
  spec,
  imageId,
  displayName,
  bootVolumeSizeGb,
}) {
  const effectiveBootGb =
    bootVolumeSizeGb !== undefined ? bootVolumeSizeGb : spec.bootVolumeSizeGb;
  const sourceDetails = {
    sourceType: 'image',
    imageId,
  };
  if (effectiveBootGb > 0) {
    sourceDetails.bootVolumeSizeInGBs = effectiveBootGb;
  }

  const metadata = {
    ssh_authorized_keys: sshPublicKey,
  };
  const userData = resolveUserDataForSpec(spec);
  if (userData) {
    metadata.user_data = userData;
  }

  const payload = {
    availabilityDomain,
    compartmentId,
    displayName,
    shape: spec.shape,
    createVnicDetails: {
      subnetId,
      assignPublicIp: settings.assignPublicIp,
    },
    metadata,
    sourceDetails,
  };

  if (spec.isFlex) {
    payload.shapeConfig = {
      ocpus: spec.ocpus,
      memoryInGBs: spec.memoryInGBs,
    };
  }

  return payload;
}

function buildInstanceName(activeInstances) {
  if (settings.targetCount <= 1) {
    return settings.displayName;
  }
  const usedNames = new Set((activeInstances || []).map((item) => String(item.displayName || '')));
  let index = 1;
  while (usedNames.has(`${settings.displayName}-${index}`)) {
    index += 1;
  }
  return `${settings.displayName}-${index}`;
}

async function waitForInstancePublicIp(auth, compartmentId, instanceId) {
  for (let i = 0; i < 8; i += 1) {
    await sleep(i === 0 ? 8000 : 7000);
    try {
      const attachments = await ociJson(
        auth,
        'iaas',
        'GET',
        `/20160918/vnicAttachments?compartmentId=${encodeURIComponent(compartmentId)}&instanceId=${encodeURIComponent(instanceId)}`,
      );
      const attached = (attachments || []).find((a) => a.vnicId && a.lifecycleState === 'ATTACHED');
      if (!attached) {
        continue;
      }
      const vnic = await ociJson(auth, 'iaas', 'GET', `/20160918/vnics/${encodeURIComponent(attached.vnicId)}`);
      if (vnic?.publicIp || !settings.assignPublicIp) {
        return {
          publicIp: vnic?.publicIp || '',
          privateIp: vnic?.privateIp || '',
        };
      }
    } catch (_) {
      // 忽略查询过程中的瞬时状态错误
    }
  }
  return { publicIp: '', privateIp: '' };
}

function inferSshUser(imageName) {
  const name = String(imageName || '').toLowerCase();
  if (name.includes('ubuntu')) {
    return 'ubuntu';
  }
  if (name.includes('oracle') || name.includes('centos') || name.includes('rocky') || name.includes('alma')) {
    return 'opc';
  }
  if (name.includes('debian')) {
    return 'debian';
  }
  return 'opc';
}

function resolveServiceHost(service, region) {
  if (OCI_SUBDOMAIN_SERVICES.has(service)) {
    return `${service}.${region}.oci.${settings.realmDomain}`;
  }
  return `${service}.${region}.${settings.realmDomain}`;
}

async function ociJson(auth, service, method, pathWithQuery, bodyObj = null) {
  const host = resolveServiceHost(service, auth.region);
  const upperMethod = method.toUpperCase();
  const bodyStr = bodyObj !== null ? JSON.stringify(bodyObj) : '';
  const bodyBuf = bodyStr ? Buffer.from(bodyStr, 'utf8') : Buffer.alloc(0);

  const dateStr = new Date().toUTCString();
  const headersToSign = ['date', '(request-target)', 'host'];
  const headerMap = {
    date: dateStr,
    '(request-target)': `${upperMethod.toLowerCase()} ${pathWithQuery}`,
    host,
  };

  const requestHeaders = {
    Host: host,
    Date: dateStr,
    Accept: 'application/json',
    'Accept-Encoding': 'gzip, deflate, br',
    'User-Agent': 'ql-script-hub-oci-grab/1.0',
  };

  if (upperMethod === 'POST' || upperMethod === 'PUT') {
    const contentSha256 = crypto.createHash('sha256').update(bodyBuf).digest('base64');
    headersToSign.push('content-length', 'content-type', 'x-content-sha256');
    headerMap['content-length'] = String(bodyBuf.length);
    headerMap['content-type'] = 'application/json';
    headerMap['x-content-sha256'] = contentSha256;

    requestHeaders['Content-Length'] = String(bodyBuf.length);
    requestHeaders['Content-Type'] = 'application/json';
    requestHeaders['x-content-sha256'] = contentSha256;
  }

  const signingString = headersToSign.map((name) => `${name}: ${headerMap[name]}`).join('\n');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingString, 'utf8');
  const signature = signer.sign(auth.keyInput, 'base64');

  const keyId = `${auth.tenancyId}/${auth.userId}/${auth.fingerprint}`;
  requestHeaders.Authorization =
    `Signature version="1",headers="${headersToSign.join(' ')}",keyId="${keyId}",algorithm="rsa-sha256",signature="${signature}"`;

  const response = await sendHttpsRequest({
    host,
    port: 443,
    method: upperMethod,
    path: pathWithQuery,
    headers: requestHeaders,
    body: bodyBuf,
    timeoutMs: settings.timeoutMs,
    proxyUrl: settings.proxyUrl,
  });

  let parsed = null;
  if (response.text) {
    try {
      parsed = JSON.parse(response.text);
    } catch (_) {
      parsed = null;
    }
  }

  if (response.status < 200 || response.status >= 300) {
    const err = new Error(
      parsed?.message || shortText(response.text) || `HTTP ${response.status}`,
    );
    err.status = response.status;
    err.code = parsed?.code || '';
    err.opcRequestId = response.headers['opc-request-id'] || '';
    throw err;
  }

  return parsed;
}

async function sendHttpsRequest({ host, port, method, path: reqPath, headers, body, timeoutMs, proxyUrl }) {
  const socket = proxyUrl ? await openHttpProxyTunnel(proxyUrl, host, port, timeoutMs) : null;

  const requestOptions = {
    host,
    port,
    method,
    path: reqPath,
    headers,
    timeout: timeoutMs,
  };
  if (socket) {
    requestOptions.agent = false;
    requestOptions.createConnection = () => tls.connect({ socket, servername: host });
  }

  return new Promise((resolve, reject) => {
    const req = https.request(requestOptions, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const rawBuf = Buffer.concat(chunks);
        const encoding = String(res.headers['content-encoding'] || '').toLowerCase();
        resolve({
          status: res.statusCode || 0,
          headers: res.headers || {},
          text: decodeBody(rawBuf, encoding),
        });
      });
    });

    req.on('timeout', () => {
      if (socket) socket.destroy();
      req.destroy(new Error(`请求超时 (${timeoutMs}ms)`));
    });
    req.on('error', (err) => {
      if (socket) socket.destroy();
      reject(err);
    });

    if (body && body.length > 0) {
      req.write(body);
    }
    req.end();
  });
}

function openHttpProxyTunnel(proxyUrl, targetHost, targetPort, timeoutMs) {
  return new Promise((resolve, reject) => {
    let parsedProxy;
    try {
      parsedProxy = new URL(proxyUrl);
    } catch (_) {
      reject(new Error(`无效的代理地址 OCI_PROXY: ${proxyUrl}`));
      return;
    }

    const proxyHost = parsedProxy.hostname;
    const proxyPort = Number(parsedProxy.port) || (parsedProxy.protocol === 'https:' ? 443 : 80);
    const connectHeaders = {
      Host: `${targetHost}:${targetPort}`,
    };
    if (parsedProxy.username || parsedProxy.password) {
      const creds = `${decodeURIComponent(parsedProxy.username)}:${decodeURIComponent(parsedProxy.password)}`;
      connectHeaders['Proxy-Authorization'] = `Basic ${Buffer.from(creds).toString('base64')}`;
    }

    const transport = parsedProxy.protocol === 'https:' ? https : http;
    const proxyReq = transport.request({
      host: proxyHost,
      port: proxyPort,
      method: 'CONNECT',
      path: `${targetHost}:${targetPort}`,
      headers: connectHeaders,
      timeout: timeoutMs,
    });

    proxyReq.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(new Error(`代理 CONNECT 失败：HTTP ${res.statusCode}`));
        return;
      }
      resolve(socket);
    });
    proxyReq.on('timeout', () => {
      proxyReq.destroy(new Error(`代理连接超时 (${timeoutMs}ms)`));
    });
    proxyReq.on('error', (err) => reject(err));
    proxyReq.end();
  });
}

function decodeBody(buffer, encoding) {
  try {
    if (encoding === 'gzip') {
      return zlib.gunzipSync(buffer).toString('utf8');
    }
    if (encoding === 'deflate') {
      return zlib.inflateSync(buffer).toString('utf8');
    }
    if (encoding === 'br' && zlib.brotliDecompressSync) {
      return zlib.brotliDecompressSync(buffer).toString('utf8');
    }
  } catch (_) {
    return buffer.toString('utf8');
  }
  return buffer.toString('utf8');
}

async function pushNotify(title, content) {
  if (!sendNotify) {
    return;
  }
  try {
    await sendNotify(title, content);
  } catch (err) {
    log(`⚠️ [通知] 发送通知失败：${err.message}`);
  }
}

function log(message) {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  const ts = local.toISOString().replace('T', ' ').slice(0, 19);
  console.log(`[${ts}] ${message}`);
}

function shortText(text, limit = 300) {
  return String(text || '').replace(/\s+/g, ' ').slice(0, limit);
}

function toInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toFloat(value, fallback) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseOptionalPositiveInt(value) {
  const text = String(value || '').trim();
  if (!text) {
    return null;
  }
  const parsed = Number.parseInt(text, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function isTrue(value) {
  return /^(1|true|yes|on)$/i.test(String(value || '').trim());
}

function normalizeTriState(value, fallback = 'auto') {
  const text = String(value || '').trim().toLowerCase();
  if (!text) {
    return fallback;
  }
  if (/^(1|true|yes|on)$/.test(text)) {
    return 'true';
  }
  if (/^(0|false|no|off)$/.test(text)) {
    return 'false';
  }
  if (text === 'auto') {
    return 'auto';
  }
  return fallback;
}

function randomInt(min, max) {
  const low = Math.ceil(Math.min(Number(min) || 0, Number(max) || 0));
  const high = Math.floor(Math.max(Number(min) || 0, Number(max) || 0));
  if (high <= low) {
    return low;
  }
  return low + Math.floor(Math.random() * (high - low + 1));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
