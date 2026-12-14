import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { promises as fs } from 'fs';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectPermissionService } from '../project/project-permission.service';
import {
  ASSET_CATEGORIES,
  type AssetCategory,
  type PresignAssetDto,
} from './dto/presign-asset.dto';

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
]);
const AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.wav',
  '.ogg',
  '.m4a',
  '.aac',
  '.webm',
]);

const IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
]);
const AUDIO_MIME_TYPES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/mp4',
  'audio/aac',
  'audio/webm',
  'audio/x-m4a',
]);

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB
const MAX_AUDIO_BYTES = 20 * 1024 * 1024; // 20MB

export type AssetStorageDriver = 'local' | 's3';

@Injectable()
export class AssetService {
  private readonly driver: AssetStorageDriver;
  private readonly localRoot: string;
  private readonly s3Bucket: string | undefined;
  private readonly s3Client: S3Client | null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissionService: ProjectPermissionService,
    private readonly configService: ConfigService,
  ) {
    const rawDriver = (
      this.configService.get<string>('ASSET_STORAGE_DRIVER') || 'local'
    ).toLowerCase();
    this.driver = rawDriver === 's3' ? 's3' : 'local';

    this.localRoot =
      this.configService.get<string>('ASSET_LOCAL_DIR') ||
      path.resolve(process.cwd(), 'assets');

    this.s3Bucket = this.configService.get<string>('S3_BUCKET_NAME')?.trim();

    if (this.driver === 's3') {
      const region =
        this.configService.get<string>('AWS_REGION') || 'ap-northeast-1';
      const accessKeyId = this.configService
        .get<string>('AWS_ACCESS_KEY_ID')
        ?.trim();
      const secretAccessKey = this.configService
        .get<string>('AWS_SECRET_ACCESS_KEY')
        ?.trim();

      this.s3Client = new S3Client({
        region,
        ...(accessKeyId && secretAccessKey
          ? { credentials: { accessKeyId, secretAccessKey } }
          : {}),
      });
    } else {
      this.s3Client = null;
    }
  }

  isAllowedCategory(val: string): val is AssetCategory {
    return (ASSET_CATEGORIES as readonly string[]).includes(val);
  }

  private sanitizeFilename(filename: string): string {
    const base = path.basename(filename).trim();
    const cleaned = base.replace(/[\\/:*?"<>|]/g, '_');
    if (!cleaned || cleaned.startsWith('.')) {
      throw new BadRequestException('無効なファイル名です。');
    }
    return cleaned;
  }

  private validateFileMeta(
    category: AssetCategory,
    safeFilename: string,
    contentType: string | undefined,
    size: number,
  ): void {
    const ext = path.extname(safeFilename).toLowerCase();
    const isImage = category === 'characters' || category === 'bg';

    if (isImage) {
      if (!IMAGE_EXTENSIONS.has(ext)) {
        throw new BadRequestException(
          `画像カテゴリ (${category}) では PNG / JPG / WEBP / GIF / SVG のみアップロード可能です。`,
        );
      }
      if (contentType && !IMAGE_MIME_TYPES.has(contentType)) {
        throw new BadRequestException(
          `許可されていないMIMEタイプです (${contentType})。`,
        );
      }
      if (size > MAX_IMAGE_BYTES) {
        throw new BadRequestException(
          '画像ファイルは 10MB 以下にしてください。',
        );
      }
    } else {
      if (!AUDIO_EXTENSIONS.has(ext)) {
        throw new BadRequestException(
          `音声カテゴリ (${category}) では MP3 / WAV / OGG / M4A / AAC / WEBM のみアップロード可能です。`,
        );
      }
      if (contentType && !AUDIO_MIME_TYPES.has(contentType)) {
        throw new BadRequestException(
          `許可されていないMIMEタイプです (${contentType})。`,
        );
      }
      if (size > MAX_AUDIO_BYTES) {
        throw new BadRequestException(
          '音声ファイルは 20MB 以下にしてください。',
        );
      }
    }
  }

  private validateSvgSafety(safeFilename: string, buffer: Buffer): void {
    const ext = path.extname(safeFilename).toLowerCase();
    if (ext !== '.svg') return;
    const content = buffer.toString('utf-8');
    if (
      /<script[\s>]/i.test(content) ||
      /\bon\w+\s*=/i.test(content) ||
      /javascript:/i.test(content)
    ) {
      throw new BadRequestException(
        'セキュリティ上の理由により、スクリプトを含むSVGファイルはアップロードできません。',
      );
    }
  }

  private getS3ClientOrThrow(): { client: S3Client; bucket: string } {
    if (!this.s3Client || !this.s3Bucket) {
      throw new InternalServerErrorException(
        'S3ストレージ設定（S3_BUCKET_NAME / AWS_REGION）が不足しています。',
      );
    }
    return { client: this.s3Client, bucket: this.s3Bucket };
  }

  private getProjectLocalRoot(projectId: number): string {
    return path.join(this.localRoot, 'projects', String(projectId));
  }

  private async listLocalCategoryFiles(
    projectId: number,
    category: AssetCategory,
  ): Promise<string[]> {
    const dir = path.join(this.getProjectLocalRoot(projectId), category);
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      return entries
        .filter((e) => e.isFile() && !e.name.startsWith('.'))
        .map((e) => e.name)
        .sort((a, b) => a.localeCompare(b, 'ja'));
    } catch {
      return [];
    }
  }

  private async listS3ProjectFiles(
    projectId: number,
  ): Promise<Record<AssetCategory, string[]>> {
    const { client, bucket } = this.getS3ClientOrThrow();
    const prefix = `projects/${projectId}/`;
    const result: Record<AssetCategory, string[]> = {
      characters: [],
      bg: [],
      bgm: [],
      se: [],
    };

    let continuationToken: string | undefined;
    do {
      const res = await client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      );

      for (const obj of res.Contents ?? []) {
        if (!obj.Key) continue;
        const rel = obj.Key.slice(prefix.length);
        const parts = rel.split('/');
        if (parts.length !== 2) continue;
        const [cat, name] = parts;
        if (this.isAllowedCategory(cat) && name && !name.startsWith('.')) {
          result[cat].push(name);
        }
      }

      continuationToken = res.IsTruncated
        ? res.NextContinuationToken
        : undefined;
    } while (continuationToken);

    for (const cat of ASSET_CATEGORIES) {
      result[cat].sort((a, b) => a.localeCompare(b, 'ja'));
    }

    return result;
  }

  async listAssets(projectId: number, userId: number) {
    await this.permissionService.requireViewer(userId, projectId);

    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, presets: true },
    });

    if (!project) {
      throw new NotFoundException('プロジェクトが見つかりません。');
    }

    let files: Record<AssetCategory, string[]>;
    if (this.driver === 's3') {
      files = await this.listS3ProjectFiles(projectId);
    } else {
      const [characters, bg, bgm, se] = await Promise.all([
        this.listLocalCategoryFiles(projectId, 'characters'),
        this.listLocalCategoryFiles(projectId, 'bg'),
        this.listLocalCategoryFiles(projectId, 'bgm'),
        this.listLocalCategoryFiles(projectId, 'se'),
      ]);
      files = { characters, bg, bgm, se };
    }

    const presets =
      project.presets && typeof project.presets === 'object'
        ? project.presets
        : {};

    return {
      files,
      presets,
      storageDriver: this.driver,
    };
  }

  async createPresignedUpload(
    projectId: number,
    dto: PresignAssetDto,
    userId: number,
  ) {
    await this.permissionService.requireEditor(userId, projectId);

    const safeFilename = this.sanitizeFilename(dto.filename);
    this.validateFileMeta(dto.category, safeFilename, dto.contentType, dto.size);

    const key = `projects/${projectId}/${dto.category}/${safeFilename}`;

    if (this.driver === 's3') {
      const { client, bucket } = this.getS3ClientOrThrow();
      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ...(dto.contentType ? { ContentType: dto.contentType } : {}),
      });

      const uploadUrl = await getSignedUrl(client, command, { expiresIn: 300 });
      return {
        mode: 's3' as const,
        uploadUrl,
        key,
        filename: safeFilename,
      };
    }

    return {
      mode: 'local' as const,
      key,
      filename: safeFilename,
    };
  }

  async uploadAssetFile(
    projectId: number,
    categoryRaw: string,
    file: Express.Multer.File | undefined,
    userId: number,
  ) {
    await this.permissionService.requireEditor(userId, projectId);

    if (!this.isAllowedCategory(categoryRaw)) {
      throw new BadRequestException('無効なアセットカテゴリです。');
    }
    if (!file) {
      throw new BadRequestException(
        'アップロードするファイルが指定されていません。',
      );
    }

    // multer の latin1 ファイル名を UTF-8 へ安全に復元（日本語ファイル名対応）
    const decodedOriginalName = Buffer.from(
      file.originalname,
      'latin1',
    ).toString('utf8');
    const safeFilename = this.sanitizeFilename(decodedOriginalName);

    this.validateFileMeta(
      categoryRaw,
      safeFilename,
      file.mimetype,
      file.size,
    );
    this.validateSvgSafety(safeFilename, file.buffer);

    if (this.driver === 's3') {
      const { client, bucket } = this.getS3ClientOrThrow();
      const key = `projects/${projectId}/${categoryRaw}/${safeFilename}`;
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: file.buffer,
          ContentType: file.mimetype || undefined,
        }),
      );
    } else {
      const targetDir = path.join(
        this.getProjectLocalRoot(projectId),
        categoryRaw,
      );
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(path.join(targetDir, safeFilename), file.buffer);
    }

    return this.listAssets(projectId, userId);
  }

  async deleteAsset(
    projectId: number,
    categoryRaw: string,
    filenameRaw: string,
    userId: number,
  ) {
    await this.permissionService.requireEditor(userId, projectId);

    if (!this.isAllowedCategory(categoryRaw)) {
      throw new BadRequestException('無効なアセットカテゴリです。');
    }
    const safeFilename = this.sanitizeFilename(filenameRaw);

    if (this.driver === 's3') {
      const { client, bucket } = this.getS3ClientOrThrow();
      const key = `projects/${projectId}/${categoryRaw}/${safeFilename}`;
      await client.send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: key,
        }),
      );
    } else {
      const targetFile = path.join(
        this.getProjectLocalRoot(projectId),
        categoryRaw,
        safeFilename,
      );
      try {
        await fs.unlink(targetFile);
      } catch {
        // ファイルが既に存在しない場合は無視
      }
    }

    return this.listAssets(projectId, userId);
  }
}
