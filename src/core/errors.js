export const ERROR_CODES = Object.freeze({
  FORBIDDEN: 'forbidden',
  NOT_FOUND: 'not_found',
  INVALID_REQUEST: 'invalid_request',
  NEEDS_CLARIFICATION: 'needs_clarification',
  INTERNAL_ERROR: 'internal_error',
});

const STATUS_BY_CODE = Object.freeze({
  [ERROR_CODES.FORBIDDEN]: 403,
  [ERROR_CODES.NOT_FOUND]: 404,
  [ERROR_CODES.INVALID_REQUEST]: 400,
  [ERROR_CODES.NEEDS_CLARIFICATION]: 400,
  [ERROR_CODES.INTERNAL_ERROR]: 500,
});

export class AppError extends Error {
  constructor(code, message, statusCode) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode ?? STATUS_BY_CODE[code] ?? 500;
  }
}

export function forbiddenError(message = 'You are not authorized to access this resource.') {
  return new AppError(ERROR_CODES.FORBIDDEN, message, 403);
}

export function notFoundError(message = 'Requested resource was not found.') {
  return new AppError(ERROR_CODES.NOT_FOUND, message, 404);
}

export function invalidRequestError(message = 'Invalid request.') {
  return new AppError(ERROR_CODES.INVALID_REQUEST, message, 400);
}

export function needsClarificationError(message = 'Additional clarification is required.') {
  return new AppError(ERROR_CODES.NEEDS_CLARIFICATION, message, 400);
}

export function toErrorResponse(err) {
  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      body: {
        ok: false,
        error: {
          code: err.code,
          message: err.message,
        },
      },
    };
  }

  return {
    statusCode: 500,
    body: {
      ok: false,
      error: {
        code: ERROR_CODES.INTERNAL_ERROR,
        message: 'An unexpected error occurred.',
      },
    },
  };
}
