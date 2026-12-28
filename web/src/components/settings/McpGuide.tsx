import { useRef, useState } from 'react'
import { CopyButton } from '@/components/ui/copy-button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { oa } from '@/i18n/oauth'
import { tk } from '@/i18n/tokens'
import { useFeature } from '@/lib/features'
import { isOn, SITE_PLACE, usePresence } from '@/lib/known'
import { useMcpEndpoint } from '@/lib/mcpEndpoint'
import { SettingsSection } from './SettingsParts'
import { Reveal } from '@/components/ui/motion'

// The text a client is configured with: the common `mcpServers` shape, with a placeholder where the token goes.
export const mcpConfig = (address: string) =>
  JSON.stringify(
    { mcpServers: { petalbook: { url: address, headers: { Authorization: 'Bearer YOUR_API_TOKEN' } } } },
    null,
    2,
  )

// A button that puts `text` on the clipboard and says so. Its target is 44px on a phone.
function CopyText({ text, label, onFailed }: { text: string; label: string; onFailed: () => void }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      onFailed()
    }
  }
  return (
    <CopyButton
      variant="outline"
      className="shrink-0"
      aria-label={label}
      copied={copied}
      words={tk}
      onClick={() => void copy()}
    />
  )
}

// How to connect an MCP client, on the page of API tokens. It is there only where /mcp is served and MCP is on for the
// person; where an administrator switched MCP off one line says so. While that is being found out nothing is, unless it was
// there the last time: then a placeholder holds its room.
export function McpGuide() {
  const g = tk.mcp
  const mcpOn = useFeature('features.mcp')
  // (Of the same answer.)
  const tokensOn = isOn(useFeature('features.tokens'))
  const mcp = useMcpEndpoint(isOn(mcpOn))
  const pending = isOn(mcpOn) && mcp.pending
  const served = usePresence('mcp.served', isOn(mcpOn) && !pending ? mcp.served : undefined, SITE_PLACE)
  const there = mcpOn === 'off' || (isOn(mcpOn) && isOn(served))
  return (
    <Reveal open={there}>
      {!there ? null : pending ? (
        <Skeleton data-slot="mcp-pending" aria-hidden="true" className="h-40 w-full" />
      ) : mcpOn === 'off' ? (
        <SettingsSection title={g.title}>
          <p className="text-sm text-muted-foreground" data-slot="mcp-off">
            {g.off}
          </p>
        </SettingsSection>
      ) : (
        <Guide address={mcp.address} configured={mcp.configured} oauth={mcp.oauth} tokens={tokensOn} />
      )}
    </Reveal>
  )
}

function Guide({
  address,
  configured,
  oauth,
  tokens,
}: {
  address: string
  configured: boolean
  oauth: boolean
  tokens: boolean
}) {
  const g = tk.mcp
  const input = useRef<HTMLInputElement>(null)
  const [failed, setFailed] = useState(false)
  const config = mcpConfig(address)
  const failure = () => {
    input.current?.select()
    setFailed(true)
  }
  return (
    <SettingsSection
      title={g.title}
      description={oauth || tokens ? `${g.help} ${oauth && tokens ? g.helpBoth : g.helpOne}` : g.help}
      id="mcp-guide-title"
    >
      <div className="grid min-w-0 gap-5" data-slot="mcp-guide">
        <div className="grid min-w-0 gap-1.5">
          <Label htmlFor="mcp-address">{g.addressLabel}</Label>
          <div className="flex min-w-0 flex-wrap gap-2">
            <Input
              ref={input}
              id="mcp-address"
              className="w-full min-w-0 flex-1 basis-56 font-mono text-xs"
              readOnly
              value={address}
              aria-describedby="mcp-address-help"
              onFocus={(e) => e.currentTarget.select()}
            />
            <CopyText text={address} label={g.copyAddress} onFailed={failure} />
          </div>
          <p id="mcp-address-help" className="text-xs break-words text-muted-foreground">
            {configured ? g.addressHelp : `${g.addressHelp} ${g.addressGuessed}`}
          </p>
          <span role="status" className="text-xs text-destructive">
            {failed ? g.copyFailed : ''}
          </span>
        </div>
        {oauth && (
          <div className="grid min-w-0 gap-1">
            <h4 className="text-sm font-medium">{g.oauthTitle}</h4>
            <p className="text-sm break-words text-muted-foreground">{g.oauthBody(oa.yours.title)}</p>
          </div>
        )}
        {tokens && (
          <div className="grid min-w-0 gap-2">
            <div className="grid min-w-0 gap-1">
              <h4 className="text-sm font-medium">{g.tokenTitle}</h4>
              <p className="text-sm break-words text-muted-foreground">{g.tokenBody}</p>
            </div>
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <h5 className="text-xs font-medium">{g.snippetTitle}</h5>
              <CopyText text={config} label={g.copySnippet} onFailed={() => setFailed(true)} />
            </div>
            <pre
              data-slot="mcp-snippet"
              tabIndex={0}
              role="region"
              aria-label={g.snippetLabel}
              className="max-w-full overflow-x-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs"
            >
              {config}
            </pre>
            <p className="text-xs break-words text-muted-foreground">{g.snippetHelp}</p>
          </div>
        )}
        {!oauth && !tokens && (
          <p className="text-sm break-words text-muted-foreground" data-slot="mcp-no-way">
            {g.noWay}
          </p>
        )}
        <div className="grid min-w-0 gap-1">
          <h4 className="text-sm font-medium">{g.abilitiesTitle}</h4>
          <ul className="list-disc space-y-1 pl-5 text-sm break-words text-muted-foreground">
            <li>{g.canRead}</li>
            <li>{g.canWrite}</li>
            <li>{g.tagsNote}</li>
          </ul>
          <p className="text-sm break-words text-muted-foreground">{g.limits}</p>
        </div>
      </div>
    </SettingsSection>
  )
}
