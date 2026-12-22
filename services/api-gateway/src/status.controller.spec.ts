import axios from 'axios';
import { StatusController } from './status.controller';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('StatusController', () => {
  beforeEach(() => jest.resetAllMocks());

  it('shares one probe round between callers', async () => {
    mockedAxios.get.mockResolvedValue({ data: 'ok' });
    const controller = new StatusController();

    const [first] = await Promise.all([
      controller.getStatus(),
      controller.getStatus(),
    ]);
    await controller.getStatus();

    expect(mockedAxios.get.mock.calls).toHaveLength(first.length);
  });

  it('reports failures without leaking upstream bodies', async () => {
    mockedAxios.get.mockImplementation((url: string) =>
      url.includes('cobol')
        ? Promise.reject(new Error('ECONNREFUSED 10.0.0.7'))
        : Promise.resolve({ data: { internal: 'secret' } }),
    );

    const nodes = await new StatusController().getStatus();

    expect(nodes.find((node) => node.name === 'COBOL')).toEqual({
      name: 'COBOL',
      port: 4022,
      status: 'offline',
    });
    expect(JSON.stringify(nodes)).not.toMatch(/secret|10\.0\.0\.7/);
  });
});
