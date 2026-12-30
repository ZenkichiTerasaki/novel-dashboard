import { Test, TestingModule } from '@nestjs/testing';
import type { Response } from 'express';
import { ScenarioController } from './scenario.controller';
import { ScenarioService } from './scenario.service';
import { SessionAuthGuard } from '../auth/session-auth.guard';

describe('ScenarioController', () => {
  let controller: ScenarioController;
  const scenarioServiceMock = {
    create: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
    exportJson: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ScenarioController],
      providers: [
        { provide: ScenarioService, useValue: scenarioServiceMock },
      ],
    })
      .overrideGuard(SessionAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<ScenarioController>(ScenarioController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('exportJson', () => {
    const sampleExport = {
      schemaVersion: '1.0' as const,
      projectId: 1,
      scenarioId: 10,
      scenarioName: '第一章_出会い',
      exportedAt: '2026-12-27T00:00:00.000Z',
      events: [],
    };

    it('download未指定時はContent-Dispositionを付けずにJSONを返す', async () => {
      scenarioServiceMock.exportJson.mockResolvedValue(sampleExport);
      const setHeader = jest.fn();
      const res = { setHeader } as unknown as Response;

      const result = await controller.exportJson(
        10,
        undefined,
        { userId: 42 },
        res,
      );

      expect(scenarioServiceMock.exportJson).toHaveBeenCalledWith(10, 42);
      expect(setHeader).not.toHaveBeenCalled();
      expect(result).toEqual(sampleExport);
    });

    it('download=true時はContent-Dispositionヘッダーを付与してJSONを返す', async () => {
      scenarioServiceMock.exportJson.mockResolvedValue(sampleExport);
      const setHeader = jest.fn();
      const res = { setHeader } as unknown as Response;

      const result = await controller.exportJson(
        10,
        'true',
        { userId: 42 },
        res,
      );

      expect(scenarioServiceMock.exportJson).toHaveBeenCalledWith(10, 42);
      expect(setHeader).toHaveBeenCalledWith(
        'Content-Disposition',
        expect.stringContaining('attachment; filename='),
      );
      expect(result).toEqual(sampleExport);
    });
  });
});
