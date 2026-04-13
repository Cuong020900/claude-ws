/**
 * Models exposed in the workspace UI. IDs must match what your Claude Code / gateway accepts.
 * Shorthands opus | sonnet | haiku remain valid for stock Anthropic setups.
 */

export type ModelProvider = 'anthropic' | 'openai' | 'google' | 'xai';

export interface AgentCatalogEntry {
  id: string;
  label: string;
  context: string;
  credits: string;
  description: string;
  provider: ModelProvider;
  /** Shown as “Mặc định” in the picker */
  isDefault?: boolean;
}

export const AGENT_MODEL_CATALOG: AgentCatalogEntry[] = [
  {
    id: 'claude-opus-4.6',
    label: 'Claude Opus 4.6',
    context: '200K',
    credits: '5 / 25',
    description: 'Mô hình mạnh nhất, dành cho tác vụ phức tạp và sáng tạo',
    provider: 'anthropic',
  },
  {
    id: 'claude-opus-4.6-fast',
    label: 'Claude Opus 4.6 Fast',
    context: '200K',
    credits: '8 / 30',
    description: 'Opus 4.6 chế độ nhanh, ưu tiên tốc độ phản hồi',
    provider: 'anthropic',
  },
  {
    id: 'claude-sonnet-4.6',
    label: 'Claude Sonnet 4.6',
    context: '200K',
    credits: '3 / 15',
    description: 'Cân bằng hiệu suất và tốc độ, phù hợp cho hầu hết tác vụ',
    provider: 'anthropic',
    isDefault: true,
  },
  {
    id: 'claude-sonnet-4.5',
    label: 'Claude Sonnet 4.5',
    context: '200K',
    credits: '3 / 15',
    description: 'Phiên bản trước của Sonnet, vẫn rất mạnh mẽ',
    provider: 'anthropic',
  },
  {
    id: 'claude-sonnet-4',
    label: 'Claude Sonnet 4',
    context: '216K',
    credits: '2 / 10',
    description: 'Mô hình Sonnet cơ bản với giá mặc định',
    provider: 'anthropic',
  },
  {
    id: 'claude-haiku-4.5',
    label: 'Claude Haiku 4.5',
    context: '200K',
    credits: '1 / 5',
    description: 'Nhanh, rẻ, lý tưởng cho tác vụ đơn giản và phản hồi tức thì',
    provider: 'anthropic',
  },
  {
    id: 'opus',
    label: 'opus (rút gọn Claude Code)',
    context: '—',
    credits: '—',
    description: 'Tên tắt Anthropic / Claude Code (tùy bản CLI)',
    provider: 'anthropic',
  },
  {
    id: 'sonnet',
    label: 'sonnet (rút gọn Claude Code)',
    context: '—',
    credits: '—',
    description: 'Tên tắt Anthropic / Claude Code (tùy bản CLI)',
    provider: 'anthropic',
  },
  {
    id: 'haiku',
    label: 'haiku (rút gọn Claude Code)',
    context: '—',
    credits: '—',
    description: 'Tên tắt Anthropic / Claude Code (tùy bản CLI)',
    provider: 'anthropic',
  },
  {
    id: 'gpt-4o',
    label: 'GPT-4o',
    context: '128K',
    credits: '2 / 5',
    description: 'Mô hình đa phương thức, hỗ trợ văn bản và hình ảnh',
    provider: 'openai',
  },
  {
    id: 'gpt-4o-mini',
    label: 'GPT-4o mini',
    context: '128K',
    credits: '1 / 3',
    description: 'Phiên bản nhỏ gọn và tiết kiệm của GPT-4o',
    provider: 'openai',
  },
  {
    id: 'gpt-4.1',
    label: 'GPT-4.1',
    context: '128K',
    credits: '2 / 10',
    description: 'Tối ưu cho coding và xử lý ngữ cảnh dài',
    provider: 'openai',
  },
  {
    id: 'gpt-5-mini',
    label: 'GPT-5 mini',
    context: '264K',
    credits: '2 / 10',
    description: 'GPT-5 phiên bản tiết kiệm với context 264K',
    provider: 'openai',
  },
  {
    id: 'gpt-5.2-codex',
    label: 'GPT-5.2 Codex',
    context: '400K',
    credits: '1.5 / 8',
    description: 'Chuyên biệt cho lập trình với context 400K khổng lồ',
    provider: 'openai',
  },
  {
    id: 'gpt-5.3-codex',
    label: 'GPT-5.3 Codex',
    context: '400K',
    credits: '2 / 10',
    description: 'Codex thế hệ mới nhất, hiệu suất coding đỉnh cao',
    provider: 'openai',
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    context: '128K',
    credits: '2 / 10',
    description: 'Mô hình cao cấp với khả năng suy luận mạnh',
    provider: 'google',
  },
  {
    id: 'gemini-3-pro-preview',
    label: 'Gemini 3 Pro (preview)',
    context: '128K',
    credits: '3 / 15',
    description: 'Gemini thế hệ 3, bản preview',
    provider: 'google',
  },
  {
    id: 'gemini-3.1-pro-preview',
    label: 'Gemini 3.1 Pro (preview)',
    context: '128K',
    credits: '3 / 15',
    description: 'Phiên bản mới nhất của Gemini Pro',
    provider: 'google',
  },
  {
    id: 'gemini-3-flash-preview',
    label: 'Gemini 3 Flash (preview)',
    context: '128K',
    credits: '2 / 10',
    description: 'Tối ưu cho tốc độ phản hồi nhanh',
    provider: 'google',
  },
  {
    id: 'grok-code-fast-1',
    label: 'Grok Code Fast 1',
    context: '—',
    credits: '—',
    description: 'xAI Grok tối ưu cho code và phản hồi nhanh',
    provider: 'xai',
  },
];

const CATALOG_IDS = new Set(AGENT_MODEL_CATALOG.map((m) => m.id));

export function isAllowedAgentModel(id: string): boolean {
  return CATALOG_IDS.has(id);
}

export function getDefaultCatalogModelId(): string {
  const def = AGENT_MODEL_CATALOG.find((m) => m.isDefault);
  return def?.id ?? 'claude-sonnet-4.6';
}
