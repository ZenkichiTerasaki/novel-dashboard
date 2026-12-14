import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export const ASSET_CATEGORIES = ['characters', 'bg', 'bgm', 'se'] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

export class PresignAssetDto {
  @IsIn(ASSET_CATEGORIES)
  category: AssetCategory;

  @IsString()
  @IsNotEmpty()
  filename: string;

  @IsString()
  @IsOptional()
  contentType?: string;

  @IsInt()
  @Min(1)
  @Max(20 * 1024 * 1024)
  size: number;
}
