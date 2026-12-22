import { BadRequestException } from '@nestjs/common';
import type { UploadedFileType } from './uploaded-file.interface';

const MAX_FILE_SIZE = 10 * 1024 * 1024;

export function validateVehicleImage(file: UploadedFileType): void {
  if (file.size <= 0 || file.size > MAX_FILE_SIZE) {
    throw new BadRequestException(
      'Image must be between 1 byte and 10 MB',
    );
  }

  const buffer = file.buffer;

  if (!buffer || buffer.length < 12) {
    throw new BadRequestException('Invalid image file');
  }

  const isPng =
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(
      Buffer.from([
        0x89, 0x50, 0x4e, 0x47,
        0x0d, 0x0a, 0x1a, 0x0a,
      ]),
    );

  const isJpeg =
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff;

  const isWebp =
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP';

  const detectedType = isPng
    ? 'image/png'
    : isJpeg
      ? 'image/jpeg'
      : isWebp
        ? 'image/webp'
        : null;

  if (!detectedType || detectedType !== file.mimetype) {
    throw new BadRequestException(
      'File content does not match a supported image format',
    );
  }
}