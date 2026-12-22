import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import type  { UploadedFileType } from './uploaded-file.interface';

@Injectable()
export class R2Service {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly publicUrl: string;

  constructor(config: ConfigService) {
    const accountId = config.getOrThrow<string>('R2_ACCOUNT_ID');
    const accessKeyId = config.getOrThrow<string>('R2_ACCESS_KEY_ID');
    const secretAccessKey = config.getOrThrow<string>(
      'R2_SECRET_ACCESS_KEY',
    );

    this.bucket = config.getOrThrow<string>('R2_BUCKET_NAME');
    this.publicUrl = config
      .getOrThrow<string>('R2_PUBLIC_URL')
      .replace(/\/+$/, '');

    this.client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });
  }

  async uploadVehicleImage(
    modelId: string,
    file: UploadedFileType,
  ) {
    const extension = this.getExtension(file.mimetype);
    const key = `vehicles/${modelId}/${randomUUID()}${extension}`;

    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: file.buffer,
          ContentType: file.mimetype,
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      );

      return {
        key,
        publicUrl: `${this.publicUrl}/${key}`,
      };
    } catch {
      throw new InternalServerErrorException(
        'Vehicle image upload failed',
      );
    }
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      }),
    );
  }

  private getExtension(mimeType: string): string {
    const extensions: Record<string, string> = {
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'image/webp': '.webp',
    };

    const extension = extensions[mimeType];

    if (!extension) {
      throw new InternalServerErrorException(
        'Unsupported image format',
      );
    }

    return extension;
  }
}