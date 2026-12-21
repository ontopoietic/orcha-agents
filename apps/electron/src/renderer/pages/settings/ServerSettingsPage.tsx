/**
 * ServerSettingsPage
 *
 * Configure the app's embedded server: a fixed port and token for
 * programs on this machine only, or for other machines on the network.
 */

import { useState, useEffect, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, Eye, EyeOff, AlertTriangle, RotateCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button, IconButton } from '@/components/ui/button'
import { Spinner } from '@craft-agent/ui'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import {
  isValidServerToken,
  MIN_SERVER_TOKEN_LENGTH,
  type ServerBindScope,
  type ServerConfig,
  type ServerStatus,
} from '@craft-agent/shared/config/server-config'

import {
  SettingsPage,
  SettingsSection,
  SettingsCard,
  SettingsCardFooter,
  SettingsRow,
  SettingsSegmentedControl,
  SettingsToggle,
  SettingsInputRow,
} from '@/components/settings'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'server',
}

interface ServerFormState {
  enabled: boolean
  bindScope: ServerBindScope
  port: string
  tlsCertPath: string
  tlsKeyPath: string
  token: string
}

function configToForm(config: ServerConfig): ServerFormState {
  return {
    enabled: config.enabled,
    bindScope: config.bindScope,
    port: String(config.port),
    tlsCertPath: config.tlsCertPath ?? '',
    tlsKeyPath: config.tlsKeyPath ?? '',
    token: config.token ?? '',
  }
}

function formToConfig(form: ServerFormState): ServerConfig {
  return {
    enabled: form.enabled,
    bindScope: form.bindScope,
    port: parseInt(form.port, 10) || 9100,
    tlsCertPath: form.tlsCertPath.trim() || undefined,
    tlsKeyPath: form.tlsKeyPath.trim() || undefined,
    token: form.token || undefined,
  }
}

export default function ServerSettingsPage() {
  const { t } = useTranslation()

  const [form, setForm] = useState<ServerFormState>({
    enabled: false,
    bindScope: 'loopback',
    port: '9100',
    tlsCertPath: '',
    tlsKeyPath: '',
    token: '',
  })
  const [savedForm, setSavedForm] = useState<ServerFormState>(form)
  const [status, setStatus] = useState<ServerStatus | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [tokenVisible, setTokenVisible] = useState(false)
  const [error, setError] = useState<string>()

  const isDirty = JSON.stringify(form) !== JSON.stringify(savedForm)

  const loadSettings = useCallback(async () => {
    try {
      const [config, serverStatus] = await Promise.all([
        window.electronAPI.getServerConfig(),
        window.electronAPI.getServerStatus(),
      ])
      const formState = configToForm(config)
      setForm(formState)
      setSavedForm(formState)
      setStatus(serverStatus)
    } catch (err) {
      console.error('Failed to load server settings:', err)
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    loadSettings()
  }, [loadSettings])

  const save = async (config: ServerConfig) => {
    setIsSaving(true)
    try {
      await window.electronAPI.setServerConfig(config)
      // Read back what was stored: the first enable generates the token
      await loadSettings()
      toast.success(t('settings.server.saved'))
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setError(msg)
      toast.error(t('settings.server.failedToSave', { message: msg }))
    } finally {
      setIsSaving(false)
    }
  }

  const handleSave = async () => {
    setError(undefined)
    const port = parseInt(form.port, 10)
    if (isNaN(port) || port < 1024 || port > 65535) {
      setError(t('settings.server.portValidation'))
      return
    }
    if (form.bindScope === 'network' && form.tlsCertPath && !form.tlsKeyPath) {
      setError(t('settings.server.privateKeyRequired'))
      return
    }
    if (form.bindScope === 'network' && form.tlsKeyPath && !form.tlsCertPath) {
      setError(t('settings.server.certificateRequired'))
      return
    }

    if (form.enabled && form.token && !isValidServerToken(form.token)) {
      setError(t('settings.server.tokenValidation', { min: MIN_SERVER_TOKEN_LENGTH }))
      return
    }

    await save(formToConfig(form))
  }

  // The token has no input field: this is the way out of an unusable one in config.json
  const handleNewToken = async () => {
    setError(undefined)
    await save({ ...formToConfig(savedForm), token: crypto.randomUUID() })
  }

  const handleReset = () => {
    setForm(savedForm)
    setError(undefined)
  }

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text)
    toast.success(t('settings.server.copiedToClipboard', { label }))
  }

  const handleBrowseCert = async () => {
    const paths = await window.electronAPI.openFileDialog()
    if (paths.length > 0) {
      setForm(f => ({ ...f, tlsCertPath: paths[0]! }))
    }
  }

  const handleBrowseKey = async () => {
    const paths = await window.electronAPI.openFileDialog()
    if (paths.length > 0) {
      setForm(f => ({ ...f, tlsKeyPath: paths[0]! }))
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Spinner className="text-tertiary" />
      </div>
    )
  }

  const hasTls = !!(form.tlsCertPath && form.tlsKeyPath)
  const needsRestart = status?.needsRestart ?? false
  const showServerDetails = form.enabled || savedForm.enabled
  const isNetwork = form.bindScope === 'network'
  const fallback = status?.fallback ?? null
  // After such a fallback only this app's windows connect: its address and token are of no use elsewhere
  const showAddress = !fallback || !!status?.acceptsClients
  const savedTokenInvalid = savedForm.enabled && !isValidServerToken(savedForm.token)

  return (
    <SettingsPage title={t("settings.server.title")} description={t("settings.server.description")}>

      {/* Enable toggle + restart banner */}
      <SettingsSection title={t("settings.server.remoteAccess")}>
        <SettingsCard>
          <SettingsToggle
            label={t("settings.server.enableServerMode")}
            description={t("settings.server.serverModeDescription")}
            checked={form.enabled}
            onCheckedChange={(enabled) => setForm(f => ({ ...f, enabled }))}
          />
          {showServerDetails && (
            <SettingsRow
              label={t("settings.server.bindScope")}
              description={isNetwork
                ? t("settings.server.bindScopeNetworkDescription")
                : t("settings.server.bindScopeLoopbackDescription")}
            >
              <SettingsSegmentedControl<ServerBindScope>
                value={form.bindScope}
                onValueChange={(bindScope) => setForm(f => ({ ...f, bindScope }))}
                options={[
                  { value: 'loopback', label: t("settings.server.bindScopeLoopback") },
                  { value: 'network', label: t("settings.server.bindScopeNetwork") },
                ]}
                aria-label={t("settings.server.bindScope")}
              />
            </SettingsRow>
          )}
        </SettingsCard>

        {status && fallback && (
          <div className="flex items-center gap-2.5 rounded-lg bg-info-tint px-3.5 py-2.5 inset-ring inset-ring-[var(--info-border)]" role="status">
            <AlertTriangle className="size-4 shrink-0 text-info" aria-hidden />
            <span className="flex-1 text-label text-foreground">
              {fallback === 'invalid-token'
                ? t("settings.server.fallbackInvalidToken", { url: status.url, min: MIN_SERVER_TOKEN_LENGTH })
                : status.acceptsClients
                  ? t("settings.server.fallbackPortLoopback", { port: status.requestedPort, url: status.url })
                  : t("settings.server.fallbackPortNetwork", { port: status.requestedPort, url: status.url })}
            </span>
            {fallback === 'invalid-token' && savedTokenInvalid && (
              <Button variant="secondary" size="sm" onClick={handleNewToken} disabled={isSaving}>
                {t("settings.server.newToken")}
              </Button>
            )}
            {fallback === 'port-in-use' && !needsRestart && (
              <Button variant="secondary" size="sm" onClick={() => window.electronAPI.relaunchApp()}>
                {t("settings.server.restartNow")}
              </Button>
            )}
          </div>
        )}

        {needsRestart && (
          <div className="flex items-center gap-2.5 rounded-lg bg-info-tint px-3.5 py-2.5 inset-ring inset-ring-[var(--info-border)]">
            <RotateCw className="size-4 shrink-0 text-info" aria-hidden />
            <span className="flex-1 text-label text-foreground">{t("settings.server.restartRequired")}</span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => window.electronAPI.relaunchApp()}
            >
              {t("settings.server.restartNow")}
            </Button>
          </div>
        )}
      </SettingsSection>

      {/* Connection + TLS — only visible when server mode is relevant */}
      {showServerDetails && (
        <SettingsSection title={t("settings.server.connectionSection")}>
          <SettingsCard>
            <SettingsInputRow
              label={t("settings.server.port")}
              value={form.port}
              onChange={(port) => setForm(f => ({ ...f, port }))}
              placeholder="9100"
            />

            {status && form.enabled && showAddress && (
              <>
                <SettingsRow label={t("common.url")}>
                  <div className="flex items-center gap-1">
                    <code className="rounded-xs bg-fill-hover px-1.5 py-0.5 font-mono text-mono-ui text-secondary">
                      {status.url}
                    </code>
                    <IconButton
                      size="sm"
                      aria-label={t("common.copy")}
                      icon={<Copy className="size-3.5" />}
                      onClick={() => handleCopy(status.url, 'URL')}
                    />
                  </div>
                </SettingsRow>

                <SettingsRow label={t("settings.server.token")}>
                  <div className="flex items-center gap-1">
                    <code className="max-w-[180px] truncate rounded-xs bg-fill-hover px-1.5 py-0.5 font-mono text-mono-ui text-secondary">
                      {tokenVisible ? status.token : '••••••••••••••••'}
                    </code>
                    <IconButton
                      size="sm"
                      aria-label={tokenVisible ? t("common.hide") : t("common.show")}
                      aria-pressed={tokenVisible}
                      icon={tokenVisible ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                      onClick={() => setTokenVisible(v => !v)}
                    />
                    <IconButton
                      size="sm"
                      aria-label={t("common.copy")}
                      icon={<Copy className="size-3.5" />}
                      onClick={() => handleCopy(status.token, 'Token')}
                    />
                  </div>
                </SettingsRow>
              </>
            )}

            {isNetwork && (
              <>
                <SettingsRow label={t("settings.server.certificate")}>
                  <div className="flex items-center gap-2">
                    <span className="max-w-[200px] truncate text-label-sm text-tertiary">
                      {form.tlsCertPath || 'Not configured'}
                    </span>
                    <Button variant="secondary" size="sm" onClick={handleBrowseCert}>
                      {t("common.browse")}
                    </Button>
                  </div>
                </SettingsRow>

                <SettingsRow label={t("settings.server.privateKey")}>
                  <div className="flex items-center gap-2">
                    <span className="max-w-[200px] truncate text-label-sm text-tertiary">
                      {form.tlsKeyPath || 'Not configured'}
                    </span>
                    <Button variant="secondary" size="sm" onClick={handleBrowseKey}>
                      {t("common.browse")}
                    </Button>
                  </div>
                </SettingsRow>
              </>
            )}
          </SettingsCard>

          {form.enabled && isNetwork && !hasTls && (
            <div className="flex items-start gap-2.5 rounded-lg bg-info-tint px-3.5 py-2.5 inset-ring inset-ring-[var(--info-border)]">
              <AlertTriangle className="mt-px size-4 shrink-0 text-info" aria-hidden />
              <span className="text-label text-foreground">
                {status?.insecureWarning
                  ? t("settings.server.insecureWarning")
                  : t("settings.server.noTlsWarning")}
              </span>
            </div>
          )}
        </SettingsSection>
      )}

      {/* Save/Reset */}
      {error && (
        <p className="text-label-sm text-destructive">{error}</p>
      )}
      {(isDirty || error) && (
        <SettingsCardFooter className="px-0">
          <Button variant="ghost" size="md" onClick={handleReset} disabled={isSaving}>
            {t("common.reset")}
          </Button>
          <Button variant="primary" size="md" onClick={handleSave} disabled={isSaving}>
            {isSaving ? <Spinner /> : null}
            {t("common.save")}
          </Button>
        </SettingsCardFooter>
      )}
    </SettingsPage>
  )
}
