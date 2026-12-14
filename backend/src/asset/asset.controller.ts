import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { type AuthenticatedUser } from '../auth/auth.service';
import { CurrentUser } from '../auth/current-user.decorator';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { AssetService } from './asset.service';
import { PresignAssetDto } from './dto/presign-asset.dto';

@Controller('projects/:projectId/assets')
@UseGuards(SessionAuthGuard)
export class AssetController {
  constructor(private readonly assetService: AssetService) {}

  @Get()
  listAssets(
    @Param('projectId', ParseIntPipe) projectId: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.assetService.listAssets(projectId, user.userId);
  }

  @Post('presign')
  presignUpload(
    @Param('projectId', ParseIntPipe) projectId: number,
    @Body() dto: PresignAssetDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.assetService.createPresignedUpload(projectId, dto, user.userId);
  }

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 20 * 1024 * 1024, // 20MB
      },
    }),
  )
  uploadAsset(
    @Param('projectId', ParseIntPipe) projectId: number,
    @Body('category') category: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.assetService.uploadAssetFile(
      projectId,
      category,
      file,
      user.userId,
    );
  }

  @Delete()
  deleteAsset(
    @Param('projectId', ParseIntPipe) projectId: number,
    @Query('category') category: string,
    @Query('filename') filename: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.assetService.deleteAsset(
      projectId,
      category,
      filename,
      user.userId,
    );
  }
}
