import { SignJWT, jwtVerify } from 'jose';
import { config } from '@root/config';
import { AuthPayload } from '@auth/interfaces/auth.interface';

// HS256 with JWT_TOKEN as the secret.
const ALGORITHM = 'HS256';
// Matches the session cookie maxAge in setupServer.ts. Tokens without exp (issued before 2026-12-20) are rejected.
export const JWT_EXPIRES_IN = '7 days';
const secret: Uint8Array = new TextEncoder().encode(config.JWT_TOKEN!);

export class JwtHelper {
  public static sign(payload: Omit<AuthPayload, 'iat' | 'exp'>): Promise<string> {
    return new SignJWT({ ...payload }).setProtectedHeader({ alg: ALGORITHM }).setIssuedAt().setExpirationTime(JWT_EXPIRES_IN).sign(secret);
  }

  // Throws if the token is malformed, has a bad signature, uses another algorithm, has no exp or has expired.
  public static async verify(token: string): Promise<AuthPayload> {
    const { payload } = await jwtVerify(token, secret, { algorithms: [ALGORITHM], requiredClaims: ['exp'] });
    return payload as unknown as AuthPayload;
  }
}
