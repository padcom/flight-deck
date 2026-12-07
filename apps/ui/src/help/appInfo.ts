// What the backend says about itself, for the Help screen.
import type { AppInfo } from '@flight-deck/contract'
import { injectable } from '../injectable'

/** The backend's own words about itself: what provides them, what injects them, and their key. */
export const [provideAppInfo, useAppInfo, APP_INFO] = injectable('word of the backend', (info: AppInfo) => info)
