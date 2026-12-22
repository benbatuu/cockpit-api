import { PrismaClient, VehicleImageStatus } from '@prisma/client';
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';

const prisma = new PrismaClient();

const config = {
  accountId: process.env.R2_ACCOUNT_ID,
  accessKeyId: process.env.R2_ACCESS_KEY_ID,
  secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  bucket: process.env.R2_BUCKET_NAME,
  publicUrl: process.env.R2_PUBLIC_URL?.replace(/\/+$/, ''),

  autoApprove: process.env.IMAGE_AUTO_APPROVE === 'true',
  concurrency: Number(process.env.IMAGE_IMPORT_CONCURRENCY ?? 1),
  delayMs: Number(process.env.IMAGE_IMPORT_DELAY_MS ?? 1000),
  maxFileSize: Number(process.env.IMAGE_MAX_FILE_SIZE ?? 10485760),

  userAgent: 'COCKPITVehicleCatalog/1.0 (vehicle image catalog importer)',
};

for (const [key, value] of Object.entries({
  R2_ACCOUNT_ID: config.accountId,
  R2_ACCESS_KEY_ID: config.accessKeyId,
  R2_SECRET_ACCESS_KEY: config.secretAccessKey,
  R2_BUCKET_NAME: config.bucket,
  R2_PUBLIC_URL: config.publicUrl,
})) {
  if (!value) {
    throw new Error(`${key} is missing from environment`);
  }
}

const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
  },
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function normalize(value) {
  return String(value ?? '')
    .toLocaleLowerCase('en')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokens(value) {
  return normalize(value)
    .split(/\s+/)
    .filter((token) => token.length >= 2);
}

function getMetadataValue(metadata, key) {
  return metadata?.[key]?.value ?? '';
}

function stripHtml(value) {
  return String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function isAllowedLicense(metadata) {
  const rawShortName = getMetadataValue(metadata, 'LicenseShortName')
    .trim()
    .toUpperCase();

  const rawLicense = getMetadataValue(metadata, 'License').trim().toLowerCase();

  if (
    rawLicense === 'cc0' ||
    rawLicense === 'pdm' ||
    rawShortName.includes('PUBLIC DOMAIN')
  ) {
    return true;
  }

  return /^CC BY(?:-SA)?(?: [0-9]+(?:\.[0-9]+)?)?$/.test(rawShortName);
}

function getLicenseName(metadata) {
  return (
    getMetadataValue(metadata, 'LicenseShortName') ||
    getMetadataValue(metadata, 'UsageTerms') ||
    getMetadataValue(metadata, 'License') ||
    'Unknown'
  );
}

function getAttribution(metadata, title) {
  const attribution = stripHtml(getMetadataValue(metadata, 'Attribution'));

  const artist = stripHtml(getMetadataValue(metadata, 'Artist'));

  const creator = attribution || artist;

  return creator
    ? `${creator} / Wikimedia Commons / ${title}`
    : `Wikimedia Commons / ${title}`;
}

function getSearchableText(page, imageInfo) {
  const metadata = imageInfo.extmetadata ?? {};

  const categories = getMetadataValue(metadata, 'Categories');
  const description = stripHtml(getMetadataValue(metadata, 'ImageDescription'));

  return normalize(
    `${page.title} ${categories.replace(/\|/g, ' ')} ${description}`,
  );
}

function getMatchInfo(page, imageInfo, make, model) {
  const searchableText = getSearchableText(page, imageInfo);
  const searchableTokens = new Set(searchableText.split(/\s+/));

  const makeTokens = tokens(make);
  const modelTokens = tokens(model);

  const matchedMakeTokens = makeTokens.filter((token) =>
    searchableTokens.has(token),
  );

  const matchedModelTokens = modelTokens.filter((token) =>
    searchableTokens.has(token),
  );

  // Marka ve modelden en az birer anlamlı eşleşme gerekli.
  const makeMatched = matchedMakeTokens.length > 0;
  const modelMatched = matchedModelTokens.length > 0;

  let score = 0;

  for (const token of matchedMakeTokens) {
    score += 5;
  }

  for (const token of matchedModelTokens) {
    score += 10;
  }

  // Başlıkta geçen eşleşmeler daha güçlü kabul edilir.
  const title = normalize(page.title);

  for (const token of matchedMakeTokens) {
    if (title.includes(token)) score += 3;
  }

  for (const token of matchedModelTokens) {
    if (title.includes(token)) score += 5;
  }

  return {
    matched: makeMatched && modelMatched,
    score,
    matchedMakeTokens,
    matchedModelTokens,
  };
}

async function fetchWithRetry(url, options = {}) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const response = await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(30000),
    });

    if (response.status === 429 || response.status >= 500) {
      const retryAfter = Number(response.headers.get('retry-after') ?? 0);

      const waitTime =
        retryAfter > 0
          ? retryAfter * 1000
          : Math.min(30000, 1000 * 2 ** attempt);

      await sleep(waitTime);
      continue;
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${url}`);
    }

    return response;
  }

  throw new Error(`Request retries exhausted: ${url}`);
}

async function findImage(make, model, type) {
  const vehicleType = type === 'MOTORCYCLE' ? 'motorcycle' : 'car';

  // Önce model odaklı, sonra daha geniş arama.
  const queries = [
    `${make} ${model} ${vehicleType}`,
    `${make} ${model}`,
    `${make} ${vehicleType}`,
  ];

  const allPages = new Map();

  for (const query of queries) {
    const url = new URL('https://commons.wikimedia.org/w/api.php');

    url.searchParams.set('action', 'query');
    url.searchParams.set('generator', 'search');
    url.searchParams.set('gsrsearch', `filetype:bitmap ${query}`);
    url.searchParams.set('gsrnamespace', '6');
    url.searchParams.set('gsrlimit', '50');
    url.searchParams.set('prop', 'imageinfo');
    url.searchParams.set('iiprop', 'url|extmetadata');
    url.searchParams.set('iiurlwidth', '1200');
    url.searchParams.set('format', 'json');
    url.searchParams.set('formatversion', '2');

    const response = await fetchWithRetry(url, {
      headers: {
        'User-Agent': config.userAgent,
      },
    });

    const data = await response.json();
    const pages = data.query?.pages ?? [];

    console.log('[WIKIMEDIA QUERY]', {
      query,
      results: pages.length,
    });

    for (const page of pages) {
      allPages.set(page.pageid, page);
    }

    await sleep(500);
  }

  const candidates = [];

  for (const page of allPages.values()) {
    const imageInfo = page.imageinfo?.[0];

    if (!imageInfo) continue;

    const metadata = imageInfo.extmetadata ?? {};

    if (!isAllowedLicense(metadata)) continue;

    const downloadUrl = imageInfo.thumburl || imageInfo.url;

    if (!downloadUrl || !imageInfo.url || !imageInfo.descriptionurl) {
      continue;
    }

    const width = imageInfo.thumbwidth || imageInfo.width || 0;

    const height = imageInfo.thumbheight || imageInfo.height || 0;

    if (width < 400 || height < 250) continue;

    const match = getMatchInfo(page, imageInfo, make, model);

    if (!match.matched) continue;

    candidates.push({
      title: page.title,
      downloadUrl,
      originalUrl: imageInfo.url,
      sourcePageUrl: imageInfo.descriptionurl,
      licenseName: getLicenseName(metadata),
      licenseUrl: getMetadataValue(metadata, 'LicenseUrl'),
      attribution: getAttribution(metadata, page.title),
      width,
      height,
      score: match.score,
      matchedMakeTokens: match.matchedMakeTokens,
      matchedModelTokens: match.matchedModelTokens,
    });
  }

  candidates.sort((a, b) => b.score - a.score);

  console.log('[WIKIMEDIA MATCHING]', {
    make,
    model,
    totalResults: allPages.size,
    matchedResults: candidates.length,
    bestCandidate: candidates[0]
      ? {
          title: candidates[0].title,
          license: candidates[0].licenseName,
          score: candidates[0].score,
          matchedMakeTokens: candidates[0].matchedMakeTokens,
          matchedModelTokens: candidates[0].matchedModelTokens,
        }
      : null,
  });

  return candidates[0] ?? null;
}

function detectImage(buffer, contentType) {
  const isPng =
    buffer.length >= 8 &&
    buffer
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;

  const isWebp =
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP';

  if (isPng && contentType === 'image/png') {
    return {
      extension: 'png',
      contentType: 'image/png',
    };
  }

  if (isJpeg && contentType === 'image/jpeg') {
    return {
      extension: 'jpg',
      contentType: 'image/jpeg',
    };
  }

  if (isWebp && contentType === 'image/webp') {
    return {
      extension: 'webp',
      contentType: 'image/webp',
    };
  }

  return null;
}

async function downloadImage(candidate) {
  const url = new URL(candidate.downloadUrl);

  if (
    url.protocol !== 'https:' ||
    !['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(url.hostname)
  ) {
    throw new Error('Invalid Wikimedia image URL');
  }

  const response = await fetchWithRetry(url, {
    headers: {
      'User-Agent': config.userAgent,
    },
  });

  const finalUrl = new URL(response.url);

  if (
    finalUrl.protocol !== 'https:' ||
    !['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(finalUrl.hostname)
  ) {
    throw new Error('Unexpected image redirect host');
  }

  const contentType = (response.headers.get('content-type') ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  const allowed = ['image/png', 'image/jpeg', 'image/webp'];

  if (!allowed.includes(contentType)) {
    throw new Error(`Unsupported image content type: ${contentType}`);
  }

  const declaredSize = Number(response.headers.get('content-length') ?? 0);

  if (declaredSize > config.maxFileSize) {
    throw new Error('Image exceeds maximum file size');
  }

  const buffer = Buffer.from(await response.arrayBuffer());

  if (buffer.length === 0 || buffer.length > config.maxFileSize) {
    throw new Error('Invalid image size');
  }

  const detected = detectImage(buffer, contentType);

  if (!detected) {
    throw new Error('Image signature does not match content type');
  }

  return {
    buffer,
    ...detected,
  };
}

async function uploadToR2(modelId, image) {
  const key = `vehicles/${modelId}/${randomUUID()}.${image.extension}`;

  await s3.send(
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      Body: image.buffer,
      ContentType: image.contentType,
      CacheControl: 'public, max-age=31536000, immutable',
    }),
  );

  return {
    key,
    publicUrl: `${config.publicUrl}/${key}`,
  };
}

async function processModel(model) {
  const make = model.make.name;
  const name = model.name;

  let uploaded = null;
  let stage = 'SEARCH';

  try {
    console.log(`[PROCESSING] ${make} ${name}`);

    const candidate = await findImage(
      make,
      name,
      model.make.type,
    );

    if (!candidate) {
      return {
        status: 'NOT_FOUND',
        model: `${make} ${name}`,
      };
    }

    console.log('[CANDIDATE SELECTED]', {
      title: candidate.title,
      url: candidate.downloadUrl,
      license: candidate.licenseName,
    });

    stage = 'DOWNLOAD';

    const downloaded = await downloadImage(candidate);

    console.log('[DOWNLOAD SUCCESS]', {
      bytes: downloaded.buffer.length,
      contentType: downloaded.contentType,
    });

    stage = 'R2_UPLOAD';

    uploaded = await uploadToR2(
      model.id,
      downloaded,
    );

    console.log('[R2 UPLOAD SUCCESS]', uploaded);

    stage = 'DATABASE';

    const status = config.autoApprove
      ? VehicleImageStatus.APPROVED
      : VehicleImageStatus.PENDING;

    await prisma.$transaction(async (tx) => {
      await tx.vehicleImage.upsert({
        where: {
          modelId: model.id,
        },
        create: {
          modelId: model.id,
          storageKey: uploaded.key,
          publicUrl: uploaded.publicUrl,
          source: 'WIKIMEDIA_COMMONS',
          sourceUrl: candidate.originalUrl,
          sourcePageUrl: candidate.sourcePageUrl,
          licenseName: candidate.licenseName,
          licenseUrl: candidate.licenseUrl,
          attribution: candidate.attribution,
          status,
        },
        update: {
          storageKey: uploaded.key,
          publicUrl: uploaded.publicUrl,
          source: 'WIKIMEDIA_COMMONS',
          sourceUrl: candidate.originalUrl,
          sourcePageUrl: candidate.sourcePageUrl,
          licenseName: candidate.licenseName,
          licenseUrl: candidate.licenseUrl,
          attribution: candidate.attribution,
          status,
        },
      });

      if (status === VehicleImageStatus.APPROVED) {
        await tx.vehicle.updateMany({
          where: { modelId: model.id },
          data: { imageUrl: uploaded.publicUrl },
        });
      }
    });

    return {
      status,
      model: `${make} ${name}`,
      image: candidate.title,
      license: candidate.licenseName,
      url: uploaded.publicUrl,
    };
  } catch (error) {
    console.error('[IMPORT ERROR]', {
      model: `${make} ${name}`,
      stage,
      name: error.name,
      message: error.message,
      code: error.Code ?? error.code,
      metadata: error.$metadata,
      stack: error.stack,
    });

    if (uploaded?.key) {
      await s3.send(
        new DeleteObjectCommand({
          Bucket: config.bucket,
          Key: uploaded.key,
        }),
      ).catch((deleteError) => {
        console.error('[R2 CLEANUP FAILED]', deleteError);
      });
    }

    return {
      status: 'FAILED',
      model: `${make} ${name}`,
      stage,
      error: error.message,
    };
  }
}

async function main() {
  const limitArg = process.argv.find((arg) => arg.startsWith('--limit='));

  const limit = limitArg ? Number(limitArg.split('=')[1]) : undefined;

  const models = await prisma.vehicleModel.findMany({
    where: {
      image: null,
    },

    include: {
      make: {
        select: {
          name: true,
          type: true,
        },
      },
    },

    orderBy: {
      id: 'asc',
    },

    ...(limit && limit > 0 ? { take: limit } : {}),
  });

  console.log('------------------------------');
  console.log('COCKPIT VEHICLE IMAGE IMPORTER');
  console.log('------------------------------');
  console.log(`Models to process: ${models.length}`);
  console.log(`Concurrency: ${config.concurrency}`);
  console.log(`Delay: ${config.delayMs}ms`);
  console.log(`Auto approve: ${config.autoApprove}`);
  console.log('Source: Wikimedia Commons');
  console.log('------------------------------');

  let nextIndex = 0;
  let completed = 0;

  const stats = {
    uploaded: 0,
    notFound: 0,
    failed: 0,
  };

  async function worker() {
    while (true) {
      const index = nextIndex++;

      if (index >= models.length) {
        return;
      }

      const model = models[index];

      const result = await processModel(model);

      completed++;

      if (
        result.status === VehicleImageStatus.PENDING ||
        result.status === VehicleImageStatus.APPROVED
      ) {
        stats.uploaded++;
      } else if (result.status === 'NOT_FOUND') {
        stats.notFound++;
      } else {
        stats.failed++;
      }

      console.log(
        `[${completed}/${models.length}]`,
        JSON.stringify(stats),
        result,
      );

      await sleep(config.delayMs);
    }
  }

  const workerCount = Math.max(
    1,
    Math.min(config.concurrency, models.length || 1),
  );

  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  console.log('------------------------------');
  console.log('IMPORT COMPLETED');
  console.log(JSON.stringify(stats, null, 2));
  console.log('------------------------------');
}

main()
  .catch((error) => {
    console.error('Import failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    s3.destroy();
  });
