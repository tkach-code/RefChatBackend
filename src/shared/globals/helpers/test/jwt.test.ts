import { SignJWT } from 'jose';
import { config } from '@root/config';
import { JwtHelper } from '@global/helpers/jwt';

const PAYLOAD = {
  userId: '60263f14648fed5246e322d9',
  uId: '1621613119252066',
  email: 'manny@me.com',
  username: 'Manny',
  avatarColor: '#9c27b0'
};
const SEVEN_DAYS_S = 7 * 24 * 60 * 60;
const secret: Uint8Array = new TextEncoder().encode(config.JWT_TOKEN!);

describe('JwtHelper', () => {
  it('should sign tokens that expire in seven days', async () => {
    const payload = await JwtHelper.verify(await JwtHelper.sign(PAYLOAD));
    expect(payload.userId).toEqual(PAYLOAD.userId);
    expect(payload.exp! - payload.iat!).toEqual(SEVEN_DAYS_S);
  });

  it('should reject a token without exp', async () => {
    const token = await new SignJWT({ ...PAYLOAD }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().sign(secret);
    await expect(JwtHelper.verify(token)).rejects.toThrow();
  });

  it('should reject an expired token', async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({ ...PAYLOAD })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt(now - SEVEN_DAYS_S - 60)
      .setExpirationTime(now - 60)
      .sign(secret);
    await expect(JwtHelper.verify(token)).rejects.toThrow();
  });
});
