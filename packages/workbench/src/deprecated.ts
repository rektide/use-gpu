import {
  Animate as An,
  Await as Aw,
  Clock as C,
  EaseToTarget as E,
  Fetch as F,
  Queue as Q,
  Router as Rr,
  Routes as Rs,
  SyncLoop as S,
} from '@use-gpu/frame';
import { deprecated } from '@use-gpu/live';

/** @hidden */
export const Animate = deprecated(An, "Animate", "@use-gpu/frame::Animate");

/** @hidden */
export const Await = deprecated(Aw, "Await", "@use-gpu/frame::Await");

/** @hidden */
export const Clock = deprecated(C, "Clock", "@use-gpu/frame::Clock");

/** @hidden */
export const EaseToTarget = deprecated(E, "EaseToTarget", "@use-gpu/frame::EaseToTarget");

/** @hidden */
export const Fetch = deprecated(F, "Fetch", "@use-gpu/frame::Fetch");

/** @hidden */
export const Queue = deprecated(Q, "Queue", "@use-gpu/frame::Queue");

/** @hidden */
export const Router = deprecated(Rr, "Router", "@use-gpu/frame::Router");

/** @hidden */
export const Routes = deprecated(Rs, "Routes", "@use-gpu/frame::Routes");

/** @hidden */
export const SyncLoop = deprecated(S, "SyncLoop", "@use-gpu/frame::SyncLoop");
