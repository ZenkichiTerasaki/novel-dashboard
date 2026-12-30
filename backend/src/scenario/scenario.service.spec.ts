import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ScenarioService } from './scenario.service';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectPermissionService } from '../project/project-permission.service';

describe('ScenarioService', () => {
  let service: ScenarioService;
  const prismaMock = {
    scenario: {
      create: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };
  const permissionMock = {
    requireOwner: jest.fn(),
    requireEditor: jest.fn(),
    requireViewer: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ScenarioService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: ProjectPermissionService, useValue: permissionMock },
      ],
    }).compile();

    service = module.get<ScenarioService>(ScenarioService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('exportJson', () => {
    it('VIEWER権限を確認して案A形式のJSONデータを返す', async () => {
      prismaMock.scenario.findUnique.mockResolvedValue({
        id: 10,
        projectId: 1,
        name: '第一章_出会い',
        events: [
          {
            id: 101,
            orderIndex: 0,
            eventType: 'bg_change',
            data: { image: 'bg_school.jpg', effect: 'fade' },
          },
          {
            id: 102,
            orderIndex: 1,
            eventType: 'text',
            data: {
              speaker: 'アリス',
              text: 'おはよう！',
              positions: { pos2: 'alice_smile.png' },
            },
          },
        ],
      });
      permissionMock.requireViewer.mockResolvedValue(undefined);

      const exported = await service.exportJson(10, 42);

      expect(prismaMock.scenario.findUnique).toHaveBeenCalledWith({
        where: { id: 10 },
        include: {
          events: {
            orderBy: { orderIndex: 'asc' },
          },
        },
      });
      expect(permissionMock.requireViewer).toHaveBeenCalledWith(42, 1);
      expect(exported.schemaVersion).toBe('1.0');
      expect(exported.projectId).toBe(1);
      expect(exported.scenarioId).toBe(10);
      expect(exported.scenarioName).toBe('第一章_出会い');
      expect(typeof exported.exportedAt).toBe('string');
      expect(exported.events).toEqual([
        {
          id: 101,
          orderIndex: 0,
          eventType: 'bg_change',
          data: { image: 'bg_school.jpg', effect: 'fade' },
        },
        {
          id: 102,
          orderIndex: 1,
          eventType: 'text',
          data: {
            speaker: 'アリス',
            text: 'おはよう！',
            positions: { pos2: 'alice_smile.png' },
          },
        },
      ]);
    });

    it('シナリオが存在しない場合はNotFoundExceptionを投げる', async () => {
      prismaMock.scenario.findUnique.mockResolvedValue(null);

      await expect(service.exportJson(999, 42)).rejects.toThrow(
        NotFoundException,
      );
      expect(permissionMock.requireViewer).not.toHaveBeenCalled();
    });

    it('閲覧権限がない場合はForbiddenExceptionを伝播する', async () => {
      prismaMock.scenario.findUnique.mockResolvedValue({
        id: 10,
        projectId: 1,
        name: '第一章_出会い',
        events: [],
      });
      permissionMock.requireViewer.mockRejectedValue(new ForbiddenException());

      await expect(service.exportJson(10, 42)).rejects.toThrow(
        ForbiddenException,
      );
    });
  });
});
