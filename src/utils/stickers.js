import shreddingUrl from '../assets/sticker-shredding.webp'
import nervousUrl from '../assets/sticker-nervous.webp'
import meltdownUrl from '../assets/sticker-meltdown.webp'
import mangoUrl from '../assets/sticker-mango.webp'
import { moodStickerKey } from './visual.js'

export const STICKERS = {
  shredding: shreddingUrl,
  nervous: nervousUrl,
  meltdown: meltdownUrl,
  mango: mangoUrl
}

export function getStickerUrl(moodId) {
  return STICKERS[moodStickerKey(moodId)] || STICKERS.shredding
}
