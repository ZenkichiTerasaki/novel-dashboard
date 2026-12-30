import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Patch,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';

import { ScenarioService } from './scenario.service';
import { CreateScenarioDto } from './dto/create-scenario.dto';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UpdateScenarioDto } from './dto/update-scenario.dto';
import { buildContentDispositionHeader } from './scenario-export';

@Controller()
export class ScenarioController {
  constructor(
    private readonly scenarioService: ScenarioService,
  ) {}

  @UseGuards(SessionAuthGuard)
  @Post('projects/:projectId/scenarios')
  create(
    @Param('projectId', ParseIntPipe)
    projectId: number,

    @Body()
    dto: CreateScenarioDto,

    @CurrentUser()
    user: any,
  ) {
    return this.scenarioService.create(
      projectId,
      dto,
      user.userId,
    );
  }

  @UseGuards(SessionAuthGuard)
  @Get('projects/:projectId/scenarios')
  findAll(
    @Param('projectId', ParseIntPipe)
    projectId: number,
    @CurrentUser() user: any,
  ) {
    return this.scenarioService.findAll(
      projectId,
      user.userId,
    );
  }

  @UseGuards(SessionAuthGuard)
  @Get('scenarios/:id')
  findOne(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: any,
  ) {
    return this.scenarioService.findOne(
      id,
      user.userId,
    );
  }

  @UseGuards(SessionAuthGuard)
  @Get('scenarios/:id/export/json')
  async exportJson(
    @Param('id', ParseIntPipe) id: number,
    @Query('download') download: string | undefined,
    @CurrentUser() user: any,
    @Res({ passthrough: true }) res: Response,
  ) {
    const exported = await this.scenarioService.exportJson(id, user.userId);
    const normalizedDownload = download?.trim().toLowerCase();
    if (normalizedDownload === 'true' || normalizedDownload === '1') {
      res.setHeader(
        'Content-Disposition',
        buildContentDispositionHeader(exported.scenarioName),
      );
    }
    return exported;
  }
  

  @UseGuards(SessionAuthGuard)
  @Patch('scenarios/:id')
  update(
    @Param('id', ParseIntPipe) id: number,

    @Body()
    dto: UpdateScenarioDto,

    @CurrentUser()
    user: any,
  ) {
    return this.scenarioService.update(
      id,
      dto,
      user.userId,
    );
  }

  @UseGuards(SessionAuthGuard)
  @Delete('scenarios/:id')
  remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: any,
  ) {
    return this.scenarioService.remove(
      id,
      user.userId,
    );
  }
}