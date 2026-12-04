import { requireOptionalNativeModule } from 'expo';

/** time: okuma anı (epoch ms) */
export type StepReading = { steps: number; bootTime: number; time: number };
type Reading = StepReading | null;

interface Native {
  readStepCounter(): Promise<Reading>;
  startBackgroundLogging(): void;
  readStepLog(): StepReading[];
  clearStepLog(upTo: number): void;
}

/**
 * Yerel modül Expo Go'da ve Android dışında yok, ya da telefonda adım sayacı yok: o zaman null.
 * Sayaç var ama birkaç saniye içinde değer göndermediyse (telefon hareketsiz) steps = -1.
 */
const native = requireOptionalNativeModule<Native>('MvmSteps');

export function readStepCounter(): Promise<Reading> {
  return native ? native.readStepCounter() : Promise.resolve(null);
}

/** Arka planda 15 dk'da bir okuma (WorkManager). Modül yoksa bir şey yapmaz. */
export function startBackgroundLogging() {
  native?.startBackgroundLogging();
}

/** Uygulama kapalıyken alınmış okumalar, eskiden yeniye. */
export function readStepLog(): StepReading[] {
  return native ? native.readStepLog() : [];
}

export function clearStepLog(upTo: number) {
  native?.clearStepLog(upTo);
}
