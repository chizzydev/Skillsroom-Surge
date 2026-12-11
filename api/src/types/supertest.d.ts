declare module "supertest" {
  type TestResponse = {
    status: number;
    body: {
      ok?: boolean;
      error?: {
        code?: string;
        details?: {
          issues?: Array<{ path: string[] }>;
        };
      };
      [key: string]: unknown;
    };
  };

  type TestRequest = Promise<TestResponse> & {
    set(name: string, value: string): TestRequest;
    send(body: unknown): TestRequest;
  };

  type TestAgent = {
    get(path: string): TestRequest;
    post(path: string): TestRequest;
    put(path: string): TestRequest;
    patch(path: string): TestRequest;
  };

  export default function request(app: unknown): TestAgent;
}
