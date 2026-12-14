import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ProjectModule } from '../project/project.module';
import { AssetController } from './asset.controller';
import { AssetService } from './asset.service';

@Module({
  imports: [PrismaModule, ProjectModule],
  controllers: [AssetController],
  providers: [AssetService],
})
export class AssetModule {}
