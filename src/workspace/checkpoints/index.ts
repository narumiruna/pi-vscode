import { checkpointCaptureWorker } from "./checkpointCaptureHost";

export { checkpointPathKey } from "./checkpointCapture";
export {
  type CheckpointHost,
  type CheckpointObservation,
  type CheckpointStatus,
  CheckpointTracker,
  type TrackedFileChange,
} from "./checkpointTracker";

export function closeCheckpointWorker(): Promise<void> {
  return checkpointCaptureWorker.close();
}
