import { config } from '@root/config';
import { CustomError } from '@global/helpers/error-handler';
import { parseDataUrl, uploadImage, uploadVideo } from '@global/helpers/media-upload';
import { mediaUrl, publicIdFromUrl } from '@global/helpers/media-url';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const MP4 = 'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDE=';

function mockFetch(status: number, body: unknown): jest.Mock {
  const fetchMock = jest.fn().mockResolvedValue({ ok: status < 300, status, json: () => Promise.resolve(body) });
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

async function uploadError(promise: Promise<unknown>): Promise<CustomError> {
  try {
    await promise;
  } catch (error) {
    return error as CustomError;
  }
  throw new Error('expected the upload to fail');
}

describe('media helpers', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe('parseDataUrl', () => {
    it('should decode a base64 data URL', () => {
      const parsed = parseDataUrl('data:image/PNG;name=a.png;base64,SGVsbG8=');
      expect(parsed?.mimeType).toEqual('image/png');
      expect(parsed?.data.toString()).toEqual('Hello');
    });

    it('should return undefined for anything else', () => {
      expect(parseDataUrl('https://example.com/a.png')).toBeUndefined();
      expect(parseDataUrl('data:image/png,not-base64')).toBeUndefined();
    });
  });

  describe('uploadImage', () => {
    it('should post the file to Openinary and return its path and URL', async () => {
      const fetchMock = mockFetch(200, {
        success: true,
        files: [{ filename: 'x.png', path: 'posts/x.png', url: '/t/posts/x.png' }]
      });

      const result = await uploadImage(PNG, 'posts');

      expect(result).toEqual({ publicId: 'posts/x.png', version: expect.stringMatching(/^\d+$/), url: mediaUrl('posts/x.png') });
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toEqual(`${config.OPENINARY_URL}/upload`);
      expect(init.headers).toEqual({ Authorization: `Bearer ${config.OPENINARY_API_KEY}` });
      const form = init.body as FormData;
      expect(form.get('folder')).toEqual('posts');
      expect(form.get('names')).toMatch(/^[0-9a-f-]{36}\.png$/);
      expect((form.get('files') as Blob).type).toEqual('image/png');
    });

    it('should reject a value that is not a data URL without calling Openinary', async () => {
      const fetchMock = mockFetch(200, {});
      const error = await uploadError(uploadImage('testing', 'posts'));
      expect(error.statusCode).toEqual(400);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('should reject a video sent as an image', async () => {
      mockFetch(200, {});
      const error = await uploadError(uploadImage(MP4, 'posts'));
      expect(error.statusCode).toEqual(400);
      expect(error.message).toContain('video/mp4');
    });

    it('should pass Openinary file errors on as bad requests', async () => {
      mockFetch(400, { success: false, errors: [{ filename: 'x.png', error: 'File too large' }] });
      const error = await uploadError(uploadImage(PNG, 'posts'));
      expect(error.statusCode).toEqual(400);
      expect(error.message).toEqual('File upload: File too large');
    });

    it('should hide other Openinary failures behind a server error', async () => {
      mockFetch(401, { error: 'Authentication required', message: 'Please provide a valid API key' });
      const error = await uploadError(uploadImage(PNG, 'posts'));
      expect(error.statusCode).toEqual(503);
      expect(error.message).toEqual('File upload: Error occurred. Try again.');
    });

    it('should report an unreachable Openinary as a server error', async () => {
      global.fetch = jest.fn().mockRejectedValue(new TypeError('fetch failed')) as unknown as typeof fetch;
      const error = await uploadError(uploadImage(PNG, 'posts'));
      expect(error.statusCode).toEqual(503);
    });
  });

  describe('uploadVideo', () => {
    it('should upload an mp4 with an .mp4 name', async () => {
      const fetchMock = mockFetch(200, { success: true, files: [{ filename: 'v.mp4', path: 'posts/v.mp4', url: '/t/posts/v.mp4' }] });
      const result = await uploadVideo(MP4, 'posts');
      expect(result.publicId).toEqual('posts/v.mp4');
      expect((fetchMock.mock.calls[0][1].body as FormData).get('names')).toMatch(/\.mp4$/);
    });
  });

  describe('mediaUrl and publicIdFromUrl', () => {
    it('should round-trip paths, including ones Openinary renamed with spaces', () => {
      const url = mediaUrl('profile/abc (1).png');
      expect(url).toEqual(`${config.OPENINARY_PUBLIC_URL}/t/profile/abc%20(1).png`);
      expect(publicIdFromUrl(url)).toEqual('profile/abc (1).png');
    });

    it('should drop a transformation segment and the query string', () => {
      expect(publicIdFromUrl(`${config.OPENINARY_PUBLIC_URL}/t/w_200,h_200,c_fill/posts/x.png?v=1`)).toEqual('posts/x.png');
    });

    it('should ignore URLs of other hosts', () => {
      expect(publicIdFromUrl('https://res.cloudinary.com/demo/image/upload/v1234/123456')).toBeUndefined();
      expect(publicIdFromUrl(`${config.OPENINARY_PUBLIC_URL}/t/`)).toBeUndefined();
    });
  });
});
