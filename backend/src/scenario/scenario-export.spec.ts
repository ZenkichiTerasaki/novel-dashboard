import {
  buildContentDispositionHeader,
  buildScenarioJsonExport,
  normalizeEventDataForExport,
  sanitizeExportFilename,
  SCENARIO_EXPORT_SCHEMA_VERSION,
} from './scenario-export';

describe('scenario-export (案A: Newtonsoft.Json前提)', () => {
  it('案Aのフォーマットで全イベント種別をorderIndex昇順に出力できる', () => {
    const exportedAt = '2026-12-27T00:00:00.000Z';
    const result = buildScenarioJsonExport(
      { id: 10, projectId: 1, name: '第一章_出会い' },
      [
        {
          id: 104,
          orderIndex: 3,
          eventType: 'custom',
          data: { params: ['shake_camera', '0.5', '10', ''] },
        },
        {
          id: 101,
          orderIndex: 0,
          eventType: 'bg_change',
          data: { image: 'bg_school.jpg', effect: 'fade' },
        },
        {
          id: 103,
          orderIndex: 2,
          eventType: 'selection',
          data: { choices: ['公園へ行く', '  ', 'カフェへ行く'] },
        },
        {
          id: 102,
          orderIndex: 1,
          eventType: 'text',
          data: {
            speaker: 'アリス',
            text: 'おはよう！\r\n今日もいい天気だね。',
            positions: {
              pos1: '',
              pos2: 'alice_smile.png',
              pos4: 'none',
              pos6: 'bob_normal.png',
            },
          },
        },
        {
          id: 105,
          orderIndex: 4,
          eventType: 'bgm_play',
          data: { bgmId: 'bgm_daily.mp3', option: 'loop' },
        },
        {
          id: 106,
          orderIndex: 5,
          eventType: 'sound_effect',
          data: { seId: 'se_chime.wav' },
        },
      ],
      exportedAt,
    );

    expect(result).toEqual({
      schemaVersion: SCENARIO_EXPORT_SCHEMA_VERSION,
      projectId: 1,
      scenarioId: 10,
      scenarioName: '第一章_出会い',
      exportedAt,
      events: [
        {
          id: 101,
          orderIndex: 0,
          eventType: 'bg_change',
          data: {
            image: 'bg_school.jpg',
            effect: 'fade',
          },
        },
        {
          id: 102,
          orderIndex: 1,
          eventType: 'text',
          data: {
            speaker: 'アリス',
            text: 'おはよう！\n今日もいい天気だね。',
            positions: {
              pos2: 'alice_smile.png',
              pos4: 'none',
              pos6: 'bob_normal.png',
            },
          },
        },
        {
          id: 103,
          orderIndex: 2,
          eventType: 'selection',
          data: {
            choices: ['公園へ行く', 'カフェへ行く'],
          },
        },
        {
          id: 104,
          orderIndex: 3,
          eventType: 'custom',
          data: {
            params: ['shake_camera', '0.5', '10'],
          },
        },
        {
          id: 105,
          orderIndex: 4,
          eventType: 'bgm_play',
          data: {
            bgmId: 'bgm_daily.mp3',
            option: 'loop',
          },
        },
        {
          id: 106,
          orderIndex: 5,
          eventType: 'sound_effect',
          data: {
            seId: 'se_chime.wav',
          },
        },
      ],
    });
  });

  it('textイベントでspeakerやpositionsが空のときは余計なキーを省略する', () => {
    expect(
      normalizeEventDataForExport('text', {
        speaker: '   ',
        text: 'ナレーション',
        positions: { pos1: '', pos2: '  ' },
      }),
    ).toEqual({
      text: 'ナレーション',
    });
  });

  it('未知のeventTypeでもdataオブジェクトをそのまま保持する', () => {
    expect(
      normalizeEventDataForExport('camera_work', {
        zoomRatio: 1.5,
        duration: 0.8,
      }),
    ).toEqual({
      zoomRatio: 1.5,
      duration: 0.8,
    });
  });

  it('ファイル名とContent-Dispositionヘッダーを安全に生成する', () => {
    expect(sanitizeExportFilename('第一章:出会い/テスト')).toBe(
      '第一章_出会い_テスト',
    );
    expect(sanitizeExportFilename('   ')).toBe('scenario');

    const header = buildContentDispositionHeader('第一章_出会い');
    expect(header).toContain('attachment; filename=');
    expect(header).toContain(
      `filename*=UTF-8''${encodeURIComponent('第一章_出会い.json')}`,
    );
  });
});
