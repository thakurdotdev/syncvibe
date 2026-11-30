/** A refusal the admin routes answer with its own status and message. */
export class AdminError extends Error {
  constructor(
    message: string,
    public statusCode = 400
  ) {
    super(message);
    this.name = 'AdminError';
  }
}
