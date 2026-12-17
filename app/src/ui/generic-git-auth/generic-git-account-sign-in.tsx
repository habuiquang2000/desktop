import * as React from 'react'

import {
  CustomGitHostPresetId,
  findGitHostPreset,
  GitHostPresets,
  normalizeGenericGitEndpoint,
  verifyGenericGitCredentials,
} from '../../lib/generic-git-auth'
import { Checkbox, CheckboxValue } from '../lib/checkbox'
import { Dialog, DialogContent, DialogError, DialogFooter } from '../dialog'
import { OkCancelButtonGroup } from '../dialog/ok-cancel-button-group'
import { LinkButton } from '../lib/link-button'
import { PasswordTextBox } from '../lib/password-text-box'
import { Row } from '../lib/row'
import { Select } from '../lib/select'
import { TextBox } from '../lib/text-box'

interface IGenericGitAccountSignInProps {
  readonly initialEndpoint?: string
  readonly onSave: (
    endpoint: string,
    username: string,
    password: string
  ) => Promise<void>
  readonly onDismiss: () => void
}

interface IGenericGitAccountSignInState {
  readonly presetId: string
  readonly serverUrl: string
  readonly username: string
  readonly password: string
  readonly error: Error | null
  readonly loading: boolean
  readonly verifySignIn: boolean
}

const DefaultIntegrationDocsUrl =
  'https://github.com/desktop/desktop/tree/development/docs/integrations'

/**
 * Dialog for signing in to a Git account outside GitHub (e.g. GitLab,
 * Bitbucket, Codeberg, Gitea, Azure DevOps, or a custom Git server).
 */
export class GenericGitAccountSignIn extends React.Component<
  IGenericGitAccountSignInProps,
  IGenericGitAccountSignInState
> {
  public constructor(props: IGenericGitAccountSignInProps) {
    super(props)

    const initialEndpoint = props.initialEndpoint ?? ''
    const matchedPreset = initialEndpoint
      ? findGitHostPreset(initialEndpoint)
      : GitHostPresets[0]

    this.state = {
      presetId: matchedPreset ? matchedPreset.id : CustomGitHostPresetId,
      serverUrl:
        initialEndpoint.length > 0 ? initialEndpoint : matchedPreset?.url ?? '',
      username: '',
      password: '',
      error: null,
      loading: false,
      verifySignIn: true,
    }
  }

  private getSelectedPreset() {
    return (
      GitHostPresets.find(p => p.id === this.state.presetId) ??
      GitHostPresets[GitHostPresets.length - 1]
    )
  }

  public render() {
    const selectedPreset = this.getSelectedPreset()
    const disabled =
      this.state.loading ||
      this.state.serverUrl.trim().length === 0 ||
      this.state.username.length === 0 ||
      this.state.password.length === 0
    const tokenHelpUrl =
      selectedPreset.tokenHelpUrl ?? DefaultIntegrationDocsUrl

    return (
      <Dialog
        id="generic-git-account-sign-in"
        title={__DARWIN__ ? 'Add Git Account' : 'Add Git account'}
        onDismissed={this.props.onDismiss}
        onSubmit={this.onSubmit}
        loading={this.state.loading}
      >
        {this.state.error && (
          <DialogError>{this.state.error.message}</DialogError>
        )}

        <DialogContent>
          <Row>
            <Select
              label="Git host"
              value={this.state.presetId}
              onChange={this.onPresetChange}
              disabled={this.state.loading}
            >
              {GitHostPresets.map(preset => (
                <option key={preset.id} value={preset.id}>
                  {preset.url.length > 0
                    ? `${preset.name} (${new URL(preset.url).hostname})`
                    : preset.name}
                </option>
              ))}
            </Select>
          </Row>

          <Row>
            <TextBox
              label="Server address"
              value={this.state.serverUrl}
              onValueChanged={this.onServerUrlChange}
              placeholder={
                selectedPreset.urlPlaceholder ?? 'https://gitlab.com'
              }
              disabled={this.state.loading}
              autoFocus={selectedPreset.url.length === 0}
            />
          </Row>

          <Row>
            <TextBox
              label="Username"
              value={this.state.username}
              onValueChanged={this.onUsernameChange}
              placeholder={selectedPreset.usernameHint}
              disabled={this.state.loading}
              autoFocus={selectedPreset.url.length > 0}
            />
          </Row>

          <Row>
            <PasswordTextBox
              label="Personal Access Token / Password"
              value={this.state.password}
              onValueChanged={this.onPasswordChange}
              ariaDescribedBy="generic-git-account-sign-in-description"
            />
          </Row>

          <Row>
            <div id="generic-git-account-sign-in-description">
              Use a Personal Access Token (or App Password) with repository
              read/write access when authenticating over HTTPS. Learn more in{' '}
              <LinkButton uri={tokenHelpUrl}>
                {selectedPreset.tokenHelpUrl
                  ? `${selectedPreset.name} token documentation`
                  : 'integration docs'}
              </LinkButton>
              .
            </div>
          </Row>

          <Row>
            <Checkbox
              label="Verify credentials before signing in"
              value={
                this.state.verifySignIn ? CheckboxValue.On : CheckboxValue.Off
              }
              onChange={this.onVerifySignInChange}
              disabled={this.state.loading}
            />
          </Row>
        </DialogContent>

        <DialogFooter>
          <OkCancelButtonGroup
            okButtonText={__DARWIN__ ? 'Sign In' : 'Sign in'}
            okButtonDisabled={disabled}
          />
        </DialogFooter>
      </Dialog>
    )
  }

  private onPresetChange = (event: React.FormEvent<HTMLSelectElement>) => {
    const presetId = event.currentTarget.value
    const preset = GitHostPresets.find(p => p.id === presetId)
    this.setState(prevState => {
      const prevPreset = GitHostPresets.find(p => p.id === prevState.presetId)
      const nextUrl =
        preset && preset.url.length > 0
          ? preset.url
          : prevPreset && prevPreset.url.length > 0
          ? ''
          : prevState.serverUrl
      return {
        presetId,
        serverUrl: nextUrl,
        error: null,
      }
    })
  }

  private onServerUrlChange = (serverUrl: string) => {
    this.setState({ serverUrl, error: null })
  }

  private onUsernameChange = (username: string) => {
    this.setState({ username, error: null })
  }

  private onPasswordChange = (password: string) => {
    this.setState({ password, error: null })
  }

  private onVerifySignInChange = (event: React.FormEvent<HTMLInputElement>) => {
    this.setState({ verifySignIn: event.currentTarget.checked, error: null })
  }

  private onSubmit = async () => {
    let endpoint: string
    try {
      endpoint = normalizeGenericGitEndpoint(this.state.serverUrl)
    } catch (e) {
      this.setState({
        error: e instanceof Error ? e : new Error(String(e)),
      })
      return
    }

    this.setState({ loading: true, error: null })
    try {
      if (this.state.verifySignIn) {
        await verifyGenericGitCredentials(
          endpoint,
          this.state.username,
          this.state.password
        )
      }
      await this.props.onSave(
        endpoint,
        this.state.username,
        this.state.password
      )
      this.props.onDismiss()
    } catch (e) {
      this.setState({
        loading: false,
        error: e instanceof Error ? e : new Error(String(e)),
      })
    }
  }
}
