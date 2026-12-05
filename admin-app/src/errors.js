// An error whose message is meant to be shown in the admin, with its HTTP status.
export class Problem extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
