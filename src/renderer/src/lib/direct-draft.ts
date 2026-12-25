import { extension } from '../../../shared/sheets/model'
import { draftExtensions, pictures, type DraftPart } from '../../../shared/chat-draft'
import { api } from '../store'

export async function readDraft(file: File): Promise<DraftPart> {
  const { name, size } = file
  const ext = extension(name)
  if (pictures.includes(ext)) {
    const image = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result).split(',')[1]!)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(file)
    })
    return { name, size, image }
  }
  if (!draftExtensions.includes(ext)) throw Error('Unsupported file')
  const text = await api.draftText(ext, new Uint8Array(await file.arrayBuffer()))
  return { name, size, text }
}
