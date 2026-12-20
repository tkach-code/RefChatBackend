import { SignJWT, jwtVerify } from 'jose';
import { config } from '@root/config';
import { AuthPayload } from '@auth/interfaces/auth.interface';

// HS256 with JWT_TOKEN as the secret, as jsonwebtoken did, so tokens issued before the switch still verify.
const ALGORITHM = 'HS256';
const secret: Uint8Array = new TextEncoder().encode(config.JWT_TOKEN!);

export class JwtHelper {
  public static sign(payload: Omit<AuthPayload, 'iat'>): Promise<string> {
    return new SignJWT({ ...payload }).setProtectedHeader({ alg: ALGORITHM }).setIssuedAt().sign(secret);
  }

  // Throws if the token is malformed, has a bad signature, or uses another algorithm.
  public static async verify(token: string): Promise<AuthPayload> {
    const { payload } = await jwtVerify(token, secret, { algorithms: [ALGORITHM] });
    return payload as unknown as AuthPayload;
  }
}
