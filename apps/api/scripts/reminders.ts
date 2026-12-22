import { handler } from '../src/lambda.ts';

// The same function AWS runs, called once from the terminal.
await handler({} as never, {} as never, () => {});
process.exit(0);
