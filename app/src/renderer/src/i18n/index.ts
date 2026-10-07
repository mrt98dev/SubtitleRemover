import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './en.json'
import vi from './vi.json'
import zh from './zh.json'

export const resources = { vi: { translation: vi }, en: { translation: en }, zh: { translation: zh } } as const

void i18n.use(initReactI18next).init({
  resources,
  lng: 'vi',
  fallbackLng: 'vi',
  interpolation: { escapeValue: false }
})

export default i18n
