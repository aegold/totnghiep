import {
  Bot,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Save,
  Server,
  Settings,
  ShieldCheck,
  Sliders,
  Trash2,
  Wrench,
} from 'lucide-react';
import { useCallback, useEffect, useState, type ReactElement } from 'react';

import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { http } from '@/lib/apiClient';
import { getRoleLabel } from '@/lib/i18n/labels';
import { cn } from '@/lib/utils';

type SettingsTab = 'ai' | 'platform' | 'ops';

interface PlatformSettings {
  platformName: string;
  maintenanceNotice: string;
  allowSelfRegistration: boolean;
  defaultExamMaxAttempts: number;
  tabSwitchWarningThreshold: number;
}

interface AiConfigView {
  provider: string;
  localLlmBaseUrl: string;
  localLlmModel: string;
  vlOcrBaseUrl: string;
  vlOcrModel: string;
  ocrServiceUrl: string;
  ocrTimeoutSeconds: number;
  openrouterModel: string;
  openrouterFallbackModels: string;
  openrouterKeyConfigured: boolean;
  openrouterKeyMasked: string;
  geminiModel: string;
  geminiKeyConfigured: boolean;
  geminiKeyMasked: string;
  openaiModel: string;
  openaiKeyConfigured: boolean;
  openaiKeyMasked: string;
  chunkSize: number;
  chunkOverlap: number;
  topK: number;
  overridesPath?: string;
  error?: string;
}

interface SettingsResponse {
  platform: PlatformSettings;
  ai: AiConfigView;
  platformSettingsPath?: string;
}

export function AdminSettingsPage(): ReactElement {
  const [tab, setTab] = useState<SettingsTab>('ai');
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [roles, setRoles] = useState<string[]>([]);
  const [showSecrets, setShowSecrets] = useState<boolean>(false);

  const [platform, setPlatform] = useState<PlatformSettings>({
    platformName: 'Adaptive LMS — Ôn thi THPT Quốc gia',
    maintenanceNotice: '',
    allowSelfRegistration: true,
    defaultExamMaxAttempts: 5,
    tabSwitchWarningThreshold: 3,
  });

  const [ai, setAi] = useState<AiConfigView>({
    provider: 'auto',
    localLlmBaseUrl: '',
    localLlmModel: '',
    vlOcrBaseUrl: '',
    vlOcrModel: '',
    ocrServiceUrl: '',
    ocrTimeoutSeconds: 60,
    openrouterModel: '',
    openrouterFallbackModels: '',
    openrouterKeyConfigured: false,
    openrouterKeyMasked: '',
    geminiModel: '',
    geminiKeyConfigured: false,
    geminiKeyMasked: '',
    openaiModel: '',
    openaiKeyConfigured: false,
    openaiKeyMasked: '',
    chunkSize: 450,
    chunkOverlap: 50,
    topK: 3,
  });

  // New API key inputs (blank = preserve current key)
  const [newKeys, setNewKeys] = useState({
    openrouterApiKey: '',
    geminiApiKey: '',
    openaiApiKey: '',
  });

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const [settingsRes, rolesRes] = await Promise.all([
        http.get<SettingsResponse>('/admin/settings'),
        http.get<string[]>('/admin/users/roles'),
      ]);
      if (settingsRes?.platform) setPlatform(settingsRes.platform);
      if (settingsRes?.ai && !settingsRes.ai.error) setAi(settingsRes.ai);
      if (Array.isArray(rolesRes)) setRoles(rolesRes);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không tải được cài đặt hệ thống.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSaveAi = async (): Promise<void> => {
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        provider: ai.provider,
        localLlmBaseUrl: ai.localLlmBaseUrl,
        localLlmModel: ai.localLlmModel,
        vlOcrBaseUrl: ai.vlOcrBaseUrl,
        vlOcrModel: ai.vlOcrModel,
        ocrServiceUrl: ai.ocrServiceUrl,
        ocrTimeoutSeconds: Number(ai.ocrTimeoutSeconds),
        openrouterModel: ai.openrouterModel,
        openrouterFallbackModels: ai.openrouterFallbackModels,
        geminiModel: ai.geminiModel,
        openaiModel: ai.openaiModel,
        chunkSize: Number(ai.chunkSize),
        chunkOverlap: Number(ai.chunkOverlap),
        topK: Number(ai.topK),
      };
      if (newKeys.openrouterApiKey.trim()) payload['openrouterApiKey'] = newKeys.openrouterApiKey.trim();
      if (newKeys.geminiApiKey.trim()) payload['geminiApiKey'] = newKeys.geminiApiKey.trim();
      if (newKeys.openaiApiKey.trim()) payload['openaiApiKey'] = newKeys.openaiApiKey.trim();

      const updated = await http.put<AiConfigView>('/admin/settings/ai', payload);
      if (updated && !updated.error) {
        setAi(updated);
        setNewKeys({ openrouterApiKey: '', geminiApiKey: '', openaiApiKey: '' });
        setNotice('Đã lưu và áp dụng nóng cấu hình AI / LLM / OCR (không cần khởi động lại).');
      } else {
        setError(updated?.error ?? 'Không lưu được cấu hình AI.');
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Lỗi khi lưu cấu hình AI.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePlatform = async (): Promise<void> => {
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const updated = await http.put<PlatformSettings>('/admin/settings/platform', platform);
      if (updated) setPlatform(updated);
      setNotice('Đã lưu cài đặt nền tảng & thi cử.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Lỗi khi lưu cài đặt nền tảng.');
    } finally {
      setSaving(false);
    }
  };

  const runAction = async (action: 'clear-be-cache' | 'clear-ai-cache' | 'reindex-rag', label: string): Promise<void> => {
    setActionBusy(action);
    setNotice(null);
    setError(null);
    try {
      await http.post(`/admin/settings/actions/${action}`, {});
      setNotice(`Đã thực hiện thành công: ${label}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Lỗi khi chạy tác vụ: ${label}.`);
    } finally {
      setActionBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cài đặt Hệ thống"
        description="Cấu hình nóng các mô hình AI / LLM / OCR, thiết lập nền tảng & thi cử và chạy tác vụ vận hành trực tiếp."
        icon={Settings}
      />

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Tabs */}
      <div className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1">
        {[
          { id: 'ai' as const, label: 'AI, LLM & OCR', icon: Bot },
          { id: 'platform' as const, label: 'Nền tảng & Thi cử', icon: Sliders },
          { id: 'ops' as const, label: 'Tác vụ Vận hành', icon: Wrench },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors',
                tab === t.id ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50',
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              {t.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-12 text-sm text-slate-500">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          Đang tải cài đặt hệ thống…
        </div>
      ) : tab === 'ai' ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle className="text-base">Mô hình &amp; Chế độ Điều phối</CardTitle>
              <Button variant="ghost" size="sm" onClick={() => setShowSecrets((s) => !s)}>
                {showSecrets ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                {showSecrets ? 'Ẩn API Key' : 'Hiện API Key mới'}
              </Button>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Chế độ AI Provider</label>
                <select
                  value={ai.provider}
                  onChange={(e) => setAi((s) => ({ ...s, provider: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="auto">auto (Tự động fallback theo chuỗi)</option>
                  <option value="local">local (Ưu tiên Qwen / Ollama nội bộ)</option>
                  <option value="openrouter">openrouter (NVIDIA / Gemma)</option>
                  <option value="gemini">gemini (Google Gemini)</option>
                  <option value="openai">openai (OpenAI GPT)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">OCR Service URL (mặc định :8006)</label>
                <Input
                  value={ai.ocrServiceUrl}
                  onChange={(e) => setAi((s) => ({ ...s, ocrServiceUrl: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Local LLM Base URL</label>
                <Input
                  value={ai.localLlmBaseUrl}
                  onChange={(e) => setAi((s) => ({ ...s, localLlmBaseUrl: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Local LLM Model</label>
                <Input
                  value={ai.localLlmModel}
                  onChange={(e) => setAi((s) => ({ ...s, localLlmModel: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Vision VL Base URL</label>
                <Input
                  value={ai.vlOcrBaseUrl}
                  onChange={(e) => setAi((s) => ({ ...s, vlOcrBaseUrl: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Vision VL Model</label>
                <Input
                  value={ai.vlOcrModel}
                  onChange={(e) => setAi((s) => ({ ...s, vlOcrModel: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  OpenRouter API Key{' '}
                  <Badge variant={ai.openrouterKeyConfigured ? 'success' : 'neutral'}>
                    {ai.openrouterKeyConfigured ? ai.openrouterKeyMasked : 'Chưa nhập'}
                  </Badge>
                </label>
                <Input
                  type={showSecrets ? 'text' : 'password'}
                  value={newKeys.openrouterApiKey}
                  onChange={(e) => setNewKeys((k) => ({ ...k, openrouterApiKey: e.target.value }))}
                  placeholder="Để trống để giữ nguyên key hiện tại"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">OpenRouter Model</label>
                <Input
                  value={ai.openrouterModel}
                  onChange={(e) => setAi((s) => ({ ...s, openrouterModel: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  Gemini API Key{' '}
                  <Badge variant={ai.geminiKeyConfigured ? 'success' : 'neutral'}>
                    {ai.geminiKeyConfigured ? ai.geminiKeyMasked : 'Chưa nhập'}
                  </Badge>
                </label>
                <Input
                  type={showSecrets ? 'text' : 'password'}
                  value={newKeys.geminiApiKey}
                  onChange={(e) => setNewKeys((k) => ({ ...k, geminiApiKey: e.target.value }))}
                  placeholder="Để trống để giữ nguyên key hiện tại"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Gemini Model</label>
                <Input
                  value={ai.geminiModel}
                  onChange={(e) => setAi((s) => ({ ...s, geminiModel: e.target.value }))}
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">
                  OpenAI API Key{' '}
                  <Badge variant={ai.openaiKeyConfigured ? 'success' : 'neutral'}>
                    {ai.openaiKeyConfigured ? ai.openaiKeyMasked : 'Chưa nhập'}
                  </Badge>
                </label>
                <Input
                  type={showSecrets ? 'text' : 'password'}
                  value={newKeys.openaiApiKey}
                  onChange={(e) => setNewKeys((k) => ({ ...k, openaiApiKey: e.target.value }))}
                  placeholder="Để trống để giữ nguyên key hiện tại"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">OpenAI Model</label>
                <Input
                  value={ai.openaiModel}
                  onChange={(e) => setAi((s) => ({ ...s, openaiModel: e.target.value }))}
                />
              </div>

              <div className="grid grid-cols-3 gap-3 md:col-span-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">RAG Chunk Size</label>
                  <Input
                    type="number"
                    value={ai.chunkSize}
                    onChange={(e) => setAi((s) => ({ ...s, chunkSize: Number(e.target.value) }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">Chunk Overlap</label>
                  <Input
                    type="number"
                    value={ai.chunkOverlap}
                    onChange={(e) => setAi((s) => ({ ...s, chunkOverlap: Number(e.target.value) }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">RAG Top-K</label>
                  <Input
                    type="number"
                    value={ai.topK}
                    onChange={(e) => setAi((s) => ({ ...s, topK: Number(e.target.value) }))}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="flex justify-end">
            <Button onClick={() => void handleSaveAi()} disabled={saving}>
              <Save className="size-4" aria-hidden="true" />
              {saving ? 'Đang áp dụng…' : 'Lưu & Áp dụng ngay'}
            </Button>
          </div>
        </div>
      ) : tab === 'platform' ? (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Server className="size-4 text-brand-600" />
                Thông số Nền tảng &amp; Quy chế Thi cử
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5 md:col-span-2">
                <label className="text-xs font-medium text-slate-700">Tên hệ thống</label>
                <Input
                  value={platform.platformName}
                  onChange={(e) => setPlatform((p) => ({ ...p, platformName: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <label className="text-xs font-medium text-slate-700">Thông báo bảo trì / Banner chung</label>
                <Input
                  value={platform.maintenanceNotice}
                  onChange={(e) => setPlatform((p) => ({ ...p, maintenanceNotice: e.target.value }))}
                  placeholder="Để trống nếu hệ thống hoạt động bình thường"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Số lượt làm bài mặc định</label>
                <Input
                  type="number"
                  min={1}
                  max={50}
                  value={platform.defaultExamMaxAttempts}
                  onChange={(e) =>
                    setPlatform((p) => ({ ...p, defaultExamMaxAttempts: Number(e.target.value) }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">Ngưỡng cảnh báo chuyển tab khi thi</label>
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={platform.tabSwitchWarningThreshold}
                  onChange={(e) =>
                    setPlatform((p) => ({ ...p, tabSwitchWarningThreshold: Number(e.target.value) }))
                  }
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700 md:col-span-2">
                <input
                  type="checkbox"
                  checked={platform.allowSelfRegistration}
                  onChange={(e) =>
                    setPlatform((p) => ({ ...p, allowSelfRegistration: e.target.checked }))
                  }
                  className="accent-brand-600"
                />
                Cho phép học sinh tự đăng ký tài khoản mới
              </label>
            </CardContent>
          </Card>

          <div className="flex justify-end">
            <Button onClick={() => void handleSavePlatform()} disabled={saving}>
              <Save className="size-4" aria-hidden="true" />
              {saving ? 'Đang lưu…' : 'Lưu cài đặt nền tảng'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Wrench className="size-4 text-brand-600" />
                Tác vụ Bảo trì &amp; Làm mới Cache
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between rounded-lg border border-slate-200 p-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">Tái lập chỉ mục RAG (ChromaDB)</p>
                  <p className="text-xs text-slate-500">Quét lại toàn bộ tài liệu PDF/Markdown cho Gia sư AI.</p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={actionBusy !== null}
                  onClick={() => void runAction('reindex-rag', 'Tái lập chỉ mục RAG')}
                >
                  <RefreshCw className={cn('size-4', actionBusy === 'reindex-rag' && 'animate-spin')} />
                  Chạy
                </Button>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-slate-200 p-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">Xóa AI Cache &amp; Reset Circuit Breakers</p>
                  <p className="text-xs text-slate-500">Giải phóng cache câu trả lời và mở lại các provider LLM.</p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={actionBusy !== null}
                  onClick={() => void runAction('clear-ai-cache', 'Xóa AI cache & reset circuit breakers')}
                >
                  <Trash2 className="size-4" />
                  Xóa
                </Button>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-slate-200 p-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">Xóa Cache Backend (Spring)</p>
                  <p className="text-xs text-slate-500">Làm mới ngay cache cấu trúc khóa học và thống kê.</p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={actionBusy !== null}
                  onClick={() => void runAction('clear-be-cache', 'Xóa cache Backend')}
                >
                  <Trash2 className="size-4" />
                  Xóa
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="size-4 text-emerald-600" />
                Phân quyền hệ thống (RBAC)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-slate-600">
              <div className="flex flex-wrap gap-2">
                {(roles.length > 0 ? roles : ['ROLE_STUDENT', 'ROLE_TEACHER', 'ROLE_ADMIN']).map(
                  (r) => (
                    <Badge key={r} variant="neutral">
                      {getRoleLabel(r)}
                    </Badge>
                  ),
                )}
              </div>
              <ul className="list-disc space-y-1 pl-5 text-xs">
                <li><b>Quản trị viên:</b> Toàn quyền quản lý user, tạo/sửa/xóa môn học, cài đặt hệ thống và xem log 3 tầng.</li>
                <li><b>Giáo viên:</b> Dùng chung toàn bộ kho 9 môn, 45 đề, 540 câu hỏi (được xóa câu hỏi, không được xóa môn học).</li>
                <li><b>Học sinh:</b> Truy cập toàn bộ khóa học, tài liệu PDF, Skill Tree, Gia sư AI và làm bài thi.</li>
              </ul>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

export default AdminSettingsPage;
