import {
  CHARACTER_SLOTS,
  type CharacterSlot,
  type Event,
  type Scenario,
  type ScenarioJsonExport,
  type ScenarioJsonExportEvent,
} from "@/types";

export const SCENARIO_JSON_SCHEMA_VERSION = "1.0" as const;

function normalizeEventForExport(ev: Event): ScenarioJsonExportEvent {
  switch (ev.eventType) {
    case "text": {
      const positions: Partial<Record<CharacterSlot, string>> = {};
      if (ev.data?.positions) {
        for (const { key } of CHARACTER_SLOTS) {
          const val = ev.data.positions[key]?.trim();
          if (val) {
            positions[key] = val;
          }
        }
      }
      const speaker = ev.data?.speaker?.trim();
      const text = (ev.data?.text ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      return {
        id: ev.id,
        orderIndex: ev.orderIndex,
        eventType: "text",
        data: {
          ...(speaker ? { speaker } : {}),
          text,
          ...(Object.keys(positions).length > 0 ? { positions } : {}),
        },
      };
    }

    case "bg_change": {
      const effect = ev.data?.effect?.trim();
      return {
        id: ev.id,
        orderIndex: ev.orderIndex,
        eventType: "bg_change",
        data: {
          image: ev.data?.image?.trim() ?? "",
          ...(effect ? { effect } : {}),
        },
      };
    }

    case "bgm_play": {
      const option = ev.data?.option?.trim();
      return {
        id: ev.id,
        orderIndex: ev.orderIndex,
        eventType: "bgm_play",
        data: {
          bgmId: ev.data?.bgmId?.trim() ?? "",
          ...(option ? { option } : {}),
        },
      };
    }

    case "sound_effect": {
      return {
        id: ev.id,
        orderIndex: ev.orderIndex,
        eventType: "sound_effect",
        data: {
          seId: ev.data?.seId?.trim() ?? "",
        },
      };
    }

    case "selection": {
      const choices = Array.isArray(ev.data?.choices)
        ? ev.data.choices.map((c) => c.trim()).filter(Boolean)
        : [];
      return {
        id: ev.id,
        orderIndex: ev.orderIndex,
        eventType: "selection",
        data: { choices },
      };
    }

    case "custom": {
      const params = Array.isArray(ev.data?.params)
        ? ev.data.params.map((p) => p.trim()).filter(Boolean)
        : [];
      return {
        id: ev.id,
        orderIndex: ev.orderIndex,
        eventType: "custom",
        data: { params },
      };
    }
  }
}

/**
 * 案A（Newtonsoft.Json前提）のシナリオ書き出しJSONオブジェクトを生成
 */
export function buildScenarioJsonExport(
  scenario: Pick<Scenario, "id" | "projectId" | "name">,
  events: Event[],
  exportedAt: string = new Date().toISOString()
): ScenarioJsonExport {
  const sorted = [...events].sort((a, b) => a.orderIndex - b.orderIndex);

  return {
    schemaVersion: SCENARIO_JSON_SCHEMA_VERSION,
    projectId: scenario.projectId,
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    exportedAt,
    events: sorted.map(normalizeEventForExport),
  };
}

/**
 * 整形済みJSON文字列へシリアライズ
 */
export function serializeScenarioJson(payload: ScenarioJsonExport): string {
  return `${JSON.stringify(payload, null, 2)}\n`;
}

/**
 * ダウンロード用の安全なファイル名を生成（拡張子なし）
 */
export function sanitizeJsonFilename(scenarioName: string): string {
  return (
    (scenarioName || "scenario")
      .trim()
      .replace(/[\\/:*?"<>|\r\n\t]/g, "_")
      .slice(0, 80) || "scenario"
  );
}

/**
 * シナリオJSONをブラウザからダウンロードする
 */
export function downloadScenarioJson(payload: ScenarioJsonExport): void {
  const json = serializeScenarioJson(payload);
  const blob = new Blob([json], { type: "application/json;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const safeName = sanitizeJsonFilename(payload.scenarioName);

  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeName}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
