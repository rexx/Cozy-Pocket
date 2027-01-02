import type { Credentials } from './syncCredentialsService';

export const protocolVersion = 2;
export const upgradeMessage = '請更新 GAS 至同步協定 v2，交易已保留在本機';
export const mockCapabilities = { status: 'success', protocolVersion, softDelete: true };

// No cache. Recheck the selected endpoint before each operation, including
// push-back after a read. Never put transaction data in this probe.
export async function protocolError(config: Credentials): Promise<string | undefined> {
  try {
    let reply = mockCapabilities;
    if (config.apiUrl !== 'mock://cloud-sync') {
      const payload = JSON.stringify({ action: 'capabilities', protocolVersion, token: config.token });
      const response = await fetch(config.apiUrl, { method: 'POST', body: new URLSearchParams({ payload }) });
      if ([401, 403].includes(response.status)) return '同步驗證失敗，請檢查 Token';
      if (!response.ok) return '無法連線至 GAS，請稍後重試';
      reply = JSON.parse(await response.text());
    }
    if (reply?.status === 'unauthorized') return '同步驗證失敗，請檢查 Token';
    if (reply?.status !== 'success' || reply.protocolVersion !== protocolVersion || reply.softDelete !== true) {
      return upgradeMessage;
    }
  } catch {
    return '無法確認 GAS 版本，請檢查連線與網址';
  }
}
