import { DEFAULT_PORT } from '../src/online/protocol.ts';
import { http } from './http.ts';

const port = Number(process.env.PORT) || DEFAULT_PORT;
http.listen(port, () => console.log(`Rooms on port ${port}`));
