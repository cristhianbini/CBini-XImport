export type SafeCode =
  | 'PATH_INVALID' | 'PATH_TRAVERSAL' | 'PATH_ABSOLUTE' | 'PATH_TOO_DEEP' | 'PATH_TOO_LONG'
  | 'ENTRY_SYMLINK' | 'ENTRY_HARDLINK' | 'ENTRY_SPECIAL' | 'ENTRY_DUPLICATE' | 'ENTRY_CONFLICT'
  | 'ARCHIVE_CORRUPT' | 'ARCHIVE_UNSUPPORTED' | 'ARCHIVE_ENCRYPTED' | 'ARCHIVE_OVERLAP'
  | 'LIMIT_ARCHIVE_SIZE' | 'LIMIT_ENTRIES' | 'LIMIT_FILE_SIZE' | 'LIMIT_TOTAL_SIZE' | 'LIMIT_RATIO' | 'LIMIT_TIME'
  | 'QUOTA_EXCEEDED' | 'DEST_NOT_EMPTY'
  | 'URL_INVALID' | 'URL_NOT_ALLOWED' | 'NET_BLOCKED_ADDRESS' | 'NET_DNS' | 'NET_REDIRECT' | 'NET_HTTP' | 'NET_TIMEOUT'
  | 'SNAPSHOT_TAMPERED';

export class SafeError extends Error {
  readonly code: SafeCode;
  constructor(code: SafeCode, message: string) {
    super(message);
    this.name = 'SafeError';
    this.code = code;
  }
}
