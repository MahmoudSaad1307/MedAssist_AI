/**
 * Standard ApiError model as required by the contract:
 * { "error": "...", "code": "...", "details": [ ... ] }
 */
export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: string[];

  constructor(status: number, code: string, error: string, details?: string[]) {
    super(error);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;

    // Maintain proper prototype chain
    Object.setPrototypeOf(this, ApiError.prototype);
  }

  static fromJson(json: { error?: string; code?: string; details?: string[] }, status = 400): ApiError {
    const errorText = json.error || 'Unknown API error';
    const code = json.code || 'UNKNOWN_ERROR';
    return new ApiError(status, code, errorText, json.details);
  }

  static networkError(message = 'Network connection failed or gateway unreachable'): ApiError {
    return new ApiError(0, 'TIMEOUT', message);
  }

  static timeout(message = 'Request timed out waiting for server response'): ApiError {
    return new ApiError(504, 'TIMEOUT', message);
  }
}

