import { defineBackground } from 'wxt/utils/define-background'
import { restore } from '../lib/sites'

export default defineBackground(() => {
  chrome.runtime.onInstalled.addListener(() => void restore())
})
