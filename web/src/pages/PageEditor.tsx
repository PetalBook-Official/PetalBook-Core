import { useParams } from 'react-router'
import { EditorHost } from '@/components/editor/EditorHost'

// The page route: the page named in the address, in the editor.
export default function PageEditor() {
  const { id = '', space = '' } = useParams()
  return <EditorHost space={space} id={id} />
}
