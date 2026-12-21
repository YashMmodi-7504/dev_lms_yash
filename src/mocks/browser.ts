import { setupWorker } from "msw/browser";
import { handlers } from "./handlers";
import { adminHandlers } from "./adminHandlers";

export const worker = setupWorker(...handlers, ...adminHandlers);
