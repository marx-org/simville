/** #57 operator controls: Bearer header / WS auth frame only, never URL tokens (09 §9.1). */
export type OperatorAuth = { token: string | null; readOnly: boolean };

export function operatorEnabled(token: string | null): boolean {
  return typeof token === 'string' && token.length > 0;
}

export function canMutate(auth: OperatorAuth): boolean {
  return !auth.readOnly && operatorEnabled(auth.token);
}

export function assertOperatorAction(auth: OperatorAuth): void {
  if (!canMutate(auth)) throw new Error('OPERATOR_AUTH_REQUIRED: operator token required');
}

export function operatorHeaders(token: string | null): Record<string, string> {
  return operatorEnabled(token) ? { Authorization: `Bearer ${token}` } : {};
}

export function websocketAuthFrame(token: string): { type: 'auth'; token: string } {
  if (!operatorEnabled(token)) throw new Error('OPERATOR_AUTH_REQUIRED: operator token required');
  return { type: 'auth', token };
}
