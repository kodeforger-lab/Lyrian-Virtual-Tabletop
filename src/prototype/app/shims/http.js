// Browser stand-in for server/lib/http.js: the preview only needs the error type the shared validators throw.
export class ApiError extends Error {
  constructor(status, code, message, details) { super(message); this.status = status; this.code = code; this.details = details; }
}
export const E = {
  notFound: (m = 'Not found.', c = 'not_found') => new ApiError(404, c, m),
  conflict: (m, c = 'conflict') => new ApiError(409, c, m),
  forbidden: (m, c = 'forbidden') => new ApiError(403, c, m),
  badRequest: (m, details) => new ApiError(400, 'validation_failed', m, details),
};
