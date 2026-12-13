declare module "supertest" {
  type TestResponse = {
    status: number;
    text: string;
    headers: Record<string, string>;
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
    query(value: Record<string, unknown>): TestRequest;
    type(value: string): TestRequest;
  };

  type TestAgent = {
    get(path: string): TestRequest;
    post(path: string): TestRequest;
    put(path: string): TestRequest;
    patch(path: string): TestRequest;
  };

  export default function request(app: unknown): TestAgent;
}
