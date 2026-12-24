import { setupWorker } from "msw/browser";
import { handlers } from "./handlers";
import { adminHandlers } from "./adminHandlers";
import { learningHandlers } from "./learningHandlers";
import { reportsHandlers } from "./reportsHandlers";
import { testsHandlers } from "./testsHandlers";

export const worker = setupWorker(...handlers, ...adminHandlers, ...learningHandlers, ...reportsHandlers, ...testsHandlers);
