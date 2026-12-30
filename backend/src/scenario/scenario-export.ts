export const SCENARIO_EXPORT_SCHEMA_VERSION = '1.0' as const;

export const CHARACTER_SLOTS = [
  'pos1',
  'pos2',
  'pos3',
  'pos4',
  'pos5',
  'pos6',
  'pos7',
] as const;

export type CharacterSlot = (typeof CHARACTER_SLOTS)[number];

export interface ScenarioJsonExportEvent {
  id: number;
  orderIndex: number;
  eventType: string;
  data: Record<string, unknown>;
}

export interface ScenarioJsonExport {
  schemaVersion: typeof SCENARIO_EXPORT_SCHEMA_VERSION;
  projectId: number;
  scenarioId: number;
  scenarioName: string;
  exportedAt: string;
  events: ScenarioJsonExportEvent[];
}

export interface ExportableScenario {
  id: number;
  projectId: number;
  name: string;
}

export interface ExportableEvent {
  id: number;
  orderIndex: number;
  eventType: string;
  data: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 案A（Newtonsoft.Json前提）向けに各イベント種別の data を正規化する
 */
export function normalizeEventDataForExport(
  eventType: string,
  rawData: unknown,
): Record<string, unknown> {
  const data = isPlainObject(rawData) ? rawData : {};

  switch (eventType) {
    case 'text': {
      const result: Record<string, unknown> = {};
      if (typeof data.speaker === 'string' && data.speaker.trim().length > 0) {
        result.speaker = data.speaker.trim();
      }
      result.text =
        typeof data.text === 'string'
          ? data.text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
          : '';

      if (isPlainObject(data.positions)) {
        const cleanedPositions: Partial<Record<CharacterSlot, string>> = {};
        for (const slot of CHARACTER_SLOTS) {
          const val = data.positions[slot];
          if (typeof val === 'string' && val.trim().length > 0) {
            cleanedPositions[slot] = val.trim();
          }
        }
        if (Object.keys(cleanedPositions).length > 0) {
          result.positions = cleanedPositions;
        }
      }
      return result;
    }

    case 'bg_change': {
      const result: Record<string, unknown> = {
        image: typeof data.image === 'string' ? data.image.trim() : '',
      };
      if (typeof data.effect === 'string' && data.effect.trim().length > 0) {
        result.effect = data.effect.trim();
      }
      return result;
    }

    case 'bgm_play': {
      const result: Record<string, unknown> = {
        bgmId: typeof data.bgmId === 'string' ? data.bgmId.trim() : '',
      };
      if (typeof data.option === 'string' && data.option.trim().length > 0) {
        result.option = data.option.trim();
      }
      return result;
    }

    case 'sound_effect': {
      return {
        seId: typeof data.seId === 'string' ? data.seId.trim() : '',
      };
    }

    case 'selection': {
      const choices = Array.isArray(data.choices)
        ? data.choices
            .map((choice) => (typeof choice === 'string' ? choice.trim() : ''))
            .filter((choice) => choice.length > 0)
        : [];
      return { choices };
    }

    case 'custom': {
      const params = Array.isArray(data.params)
        ? data.params
            .map((param) =>
              typeof param === 'string'
                ? param.trim()
                : param === null || param === undefined
                  ? ''
                  : String(param).trim(),
            )
            .filter((param) => param.length > 0)
        : [];
      return { params };
    }

    default:
      return { ...data };
  }
}

export function buildScenarioJsonExport(
  scenario: ExportableScenario,
  events: ExportableEvent[],
  exportedAt: string = new Date().toISOString(),
): ScenarioJsonExport {
  const sorted = [...events].sort((a, b) => a.orderIndex - b.orderIndex);

  return {
    schemaVersion: SCENARIO_EXPORT_SCHEMA_VERSION,
    projectId: scenario.projectId,
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    exportedAt,
    events: sorted.map((event) => ({
      id: event.id,
      orderIndex: event.orderIndex,
      eventType: event.eventType,
      data: normalizeEventDataForExport(event.eventType, event.data),
    })),
  };
}

export function sanitizeExportFilename(scenarioName: string): string {
  const safe = (scenarioName || 'scenario')
    .trim()
    .replace(/[\\/:*?"<>|\r\n\t]/g, '_')
    .slice(0, 80);
  return safe || 'scenario';
}

export function buildContentDispositionHeader(scenarioName: string): string {
  const safeName = sanitizeExportFilename(scenarioName);
  const asciiFallback =
    safeName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_') || 'scenario';
  const encoded = encodeURIComponent(`${safeName}.json`);
  return `attachment; filename="${asciiFallback}.json"; filename*=UTF-8''${encoded}`;
}
