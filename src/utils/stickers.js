import shreddingUrl from '../assets/sticker-shredding.webp'
import nervousUrl from '../assets/sticker-nervous.webp'
import meltdownUrl from '../assets/sticker-meltdown.webp'
import mangoUrl from '../assets/sticker-mango.webp'
import sceneShreddingUrl from '../assets/modal-scene-shredding.webp'
import sceneNervousUrl from '../assets/modal-scene-nervous.webp'
import sceneMeltdownUrl from '../assets/modal-scene-meltdown.webp'
import sceneMangoUrl from '../assets/modal-scene-mango.webp'
import { moodStickerKey } from './visual.js'

export const STICKERS = {
  shredding: shreddingUrl,
  nervous: nervousUrl,
  meltdown: meltdownUrl,
  mango: mangoUrl
}

export const MODAL_SCENES = {
  shredding: sceneShreddingUrl,
  nervous: sceneNervousUrl,
  meltdown: sceneMeltdownUrl,
  mango: sceneMangoUrl
}

export function getStickerUrl(moodId) {
  return STICKERS[moodStickerKey(moodId)] || STICKERS.shredding
}

export function getModalSceneUrl(moodId) {
  return MODAL_SCENES[moodStickerKey(moodId)] || MODAL_SCENES.shredding
}
