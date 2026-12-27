import { getApiBaseUrl } from './config';
import { getToken } from './storage';

export class ApiError extends Error {
  status: number;
  code: string;
  data: unknown;
  constructor(status: number, message: string, code = 'ERROR', data?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function apiRequest<T = any>(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  options?: { auth?: boolean }
): Promise<T> {
  const baseUrl = await getApiBaseUrl();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };

  if (options?.auth !== false) {
    const token = await getToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new ApiError(
      0,
      'Cannot reach the MitraChat server. Check your internet connection or server URL.',
      'NETWORK_ERROR',
      err
    );
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      response.status,
      data?.error || `Request failed (${response.status})`,
      data?.code || 'ERROR',
      data
    );
  }

  return data as T;
}

export async function uploadFileToPresignedUrl(
  uploadUrl: string,
  fileUri: string,
  contentType: string
): Promise<void> {
  const fileResp = await fetch(fileUri);
  const blob = await fileResp.blob();
  const putResp = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: blob,
  });
  if (!putResp.ok) {
    throw new Error(`Upload failed with status ${putResp.status}`);
  }
}
