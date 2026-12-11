import * as React from 'react'
import { DialogContent } from '../dialog'
import { RefNameTextBox } from '../lib/ref-name-text-box'
import { Ref } from '../lib/ref'
import { LinkButton } from '../lib/link-button'
import { Account } from '../../models/account'
import { GitConfigUserForm } from '../lib/git-config-user-form'
import { TabBar } from '../tab-bar'
import { Checkbox, CheckboxValue } from '../lib/checkbox'
import { Select } from '../lib/select'
import { TextBox } from '../lib/text-box'
import { Button } from '../lib/button'
import { getGitIgnoreNames } from '../add-repository/gitignores'
import {
  shellFriendlyNames,
  SupportedHooksEnvShell,
} from '../../lib/hooks/config'

interface IGitProps {
  readonly name: string
  readonly email: string
  readonly defaultBranch: string
  readonly isLoadingGitConfig: boolean

  readonly accounts: ReadonlyArray<Account>

  readonly onNameChanged: (name: string) => void
  readonly onEmailChanged: (email: string) => void
  readonly onDefaultBranchChanged: (defaultBranch: string) => void

  readonly onEditGlobalGitConfig: () => void

  readonly selectedTabIndex?: number
  readonly onSelectedTabIndexChanged: (index: number) => void

  readonly onEnableGitHookEnvChanged: (enableGitHookEnv: boolean) => void
  readonly onCacheGitHookEnvChanged: (cacheGitHookEnv: boolean) => void
  readonly onSelectedShellChanged: (selectedShell: string) => void

  readonly enableGitHookEnv: boolean
  readonly cacheGitHookEnv: boolean
  readonly selectedShell: string

  readonly hiddenGitIgnores: ReadonlyArray<string>
  readonly onHiddenGitIgnoresChanged: (
    hiddenGitIgnores: ReadonlyArray<string>
  ) => void
}

interface IGitState {
  readonly gitIgnoreNames: ReadonlyArray<string> | null
  readonly gitIgnoreFilter: string
}

const windowsShells: ReadonlyArray<SupportedHooksEnvShell> = [
  'git-bash',
  'pwsh',
  'powershell',
  'cmd',
]

export class Git extends React.Component<IGitProps, IGitState> {
  private isComponentMounted = false

  public constructor(props: IGitProps) {
    super(props)

    this.state = {
      gitIgnoreNames: null,
      gitIgnoreFilter: '',
    }
  }

  public async componentDidMount() {
    this.isComponentMounted = true
    const gitIgnoreNames = await getGitIgnoreNames()
    if (this.isComponentMounted) {
      this.setState({ gitIgnoreNames })
    }
  }

  public componentWillUnmount() {
    this.isComponentMounted = false
  }
  private get selectedTabIndex() {
    return this.props.selectedTabIndex ?? 0
  }

  private onTabClicked = (index: number) => {
    this.props.onSelectedTabIndexChanged?.(index)
  }

  private onEnableGitHookEnvChanged = (
    event: React.FormEvent<HTMLInputElement>
  ) => {
    this.props.onEnableGitHookEnvChanged(event.currentTarget.checked)
  }

  private onCacheGitHookEnvChanged = (
    event: React.FormEvent<HTMLInputElement>
  ) => {
    this.props.onCacheGitHookEnvChanged(event.currentTarget.checked)
  }

  private onSelectedShellChanged = (
    event: React.FormEvent<HTMLSelectElement>
  ) => {
    this.props.onSelectedShellChanged(event.currentTarget.value)
  }

  private renderHooksSettings() {
    return (
      <>
        <Checkbox
          label="Load Git hook environment variables from shell"
          ariaDescribedBy="git-hooks-env-description"
          value={
            this.props.enableGitHookEnv ? CheckboxValue.On : CheckboxValue.Off
          }
          onChange={this.onEnableGitHookEnvChanged}
        />
        <p id="git-hooks-env-description" className="settings-description">
          When enabled, GitHub Desktop will attempt to load environment
          variables from your shell when executing Git hooks. This is useful if
          your Git hooks depend on environment variables set in your shell
          configuration files, a common practice for version managers such as
          nvm, rbenv, asdf, etc.
        </p>

        {this.props.enableGitHookEnv && __WIN32__ && (
          <>
            <Select
              className="git-hook-shell-select"
              label={'Shell to use when loading environment'}
              value={this.props.selectedShell}
              onChange={this.onSelectedShellChanged}
            >
              {windowsShells
                .map(s => ({ key: s, title: shellFriendlyNames[s] }))
                .map(s => (
                  <option key={s.key} value={s.key}>
                    {s.title}
                  </option>
                ))}
            </Select>
          </>
        )}

        {this.props.enableGitHookEnv && (
          <>
            <Checkbox
              label="Cache Git hook environment variables"
              ariaDescribedBy="git-hooks-cache-description"
              onChange={this.onCacheGitHookEnvChanged}
              value={
                this.props.cacheGitHookEnv
                  ? CheckboxValue.On
                  : CheckboxValue.Off
              }
            />

            <div
              id="git-hooks-cache-description"
              className="settings-description"
            >
              Cache hook environment variables to improve performance. Disable
              if your hooks rely on frequently changing environment variables.
            </div>
          </>
        )}
      </>
    )
  }

  public render() {
    return (
      <DialogContent className="git-preferences">
        <TabBar
          selectedIndex={this.selectedTabIndex}
          onTabClicked={this.onTabClicked}
        >
          <span>Author</span>
          <span>Default branch</span>
          <span>Hooks</span>
          <span>Gitignore</span>
        </TabBar>
        <div className="git-preferences-content">{this.renderCurrentTab()}</div>
      </DialogContent>
    )
  }

  private renderCurrentTab() {
    if (this.selectedTabIndex === 0) {
      return this.renderGitConfigAuthorInfo()
    } else if (this.selectedTabIndex === 1) {
      return this.renderDefaultBranchSetting()
    } else if (this.selectedTabIndex === 2) {
      return this.renderHooksSettings()
    } else if (this.selectedTabIndex === 3) {
      return this.renderGitIgnoreSettings()
    }

    return null
  }

  private renderGitConfigAuthorInfo() {
    return (
      <>
        <GitConfigUserForm
          email={this.props.email}
          name={this.props.name}
          isLoadingGitConfig={this.props.isLoadingGitConfig}
          accounts={this.props.accounts}
          onEmailChanged={this.props.onEmailChanged}
          onNameChanged={this.props.onNameChanged}
        />
        {this.renderEditGlobalGitConfigInfo()}
      </>
    )
  }

  private renderDefaultBranchSetting() {
    return (
      <div className="default-branch-component">
        <h2 id="default-branch-heading">
          Default branch name for new repositories
        </h2>

        <RefNameTextBox
          initialValue={this.props.defaultBranch}
          onValueChange={this.props.onDefaultBranchChanged}
          ariaLabelledBy={'default-branch-heading'}
          ariaDescribedBy="default-branch-description"
          warningMessageVerb="saved"
        />

        <p id="default-branch-description" className="settings-description">
          GitHub's default branch name is <Ref>main</Ref>. You may want to
          change it due to different workflows, or because your integrations
          still require the historical default branch name of <Ref>master</Ref>.
        </p>

        {this.renderEditGlobalGitConfigInfo()}
      </div>
    )
  }

  private onGitIgnoreFilterChanged = (gitIgnoreFilter: string) => {
    this.setState({ gitIgnoreFilter })
  }

  private onShowAllGitIgnores = () => {
    this.props.onHiddenGitIgnoresChanged([])
  }

  private onHideAllGitIgnores = () => {
    if (this.state.gitIgnoreNames === null) {
      return
    }
    this.props.onHiddenGitIgnoresChanged([...this.state.gitIgnoreNames])
  }

  private onToggleGitIgnore = (name: string) => {
    return (event: React.FormEvent<HTMLInputElement>) => {
      const checked = event.currentTarget.checked
      const hiddenSet = new Set(this.props.hiddenGitIgnores)

      if (checked) {
        hiddenSet.delete(name)
      } else {
        hiddenSet.add(name)
      }

      this.props.onHiddenGitIgnoresChanged(Array.from(hiddenSet))
    }
  }

  private renderGitIgnoreSettings() {
    const allNames = this.state.gitIgnoreNames
    const hiddenSet = new Set(this.props.hiddenGitIgnores)
    const filter = this.state.gitIgnoreFilter.trim().toLowerCase()
    const filteredNames =
      allNames === null
        ? []
        : filter.length === 0
        ? allNames
        : allNames.filter(name => name.toLowerCase().includes(filter))

    const visibleCount =
      allNames === null
        ? 0
        : allNames.filter(name => !hiddenSet.has(name)).length

    return (
      <div className="gitignore-preferences">
        <p className="settings-description">
          Choose which <Ref>.gitignore</Ref> templates appear in the Git ignore
          list when creating a new repository.
        </p>

        <div className="gitignore-preferences-controls">
          <TextBox
            placeholder="Filter gitignore templates…"
            value={this.state.gitIgnoreFilter}
            onValueChanged={this.onGitIgnoreFilterChanged}
          />
          <Button
            type="button"
            onClick={this.onShowAllGitIgnores}
            disabled={
              allNames === null || this.props.hiddenGitIgnores.length === 0
            }
          >
            Show all
          </Button>
          <Button
            type="button"
            onClick={this.onHideAllGitIgnores}
            disabled={allNames === null || visibleCount === 0}
          >
            Hide all
          </Button>
        </div>

        {allNames === null ? (
          <p className="settings-description">Loading templates…</p>
        ) : (
          <>
            <p className="settings-description gitignore-visibility-summary">
              Showing {visibleCount} of {allNames.length} templates
            </p>
            <div className="gitignore-visibility-list">
              {filteredNames.length === 0 ? (
                <p className="settings-description">
                  No templates match your filter.
                </p>
              ) : (
                filteredNames.map(name => (
                  <Checkbox
                    key={name}
                    label={name}
                    value={
                      hiddenSet.has(name) ? CheckboxValue.Off : CheckboxValue.On
                    }
                    onChange={this.onToggleGitIgnore(name)}
                  />
                ))
              )}
            </div>
          </>
        )}
      </div>
    )
  }

  private renderEditGlobalGitConfigInfo() {
    return (
      <p className="settings-description">
        These preferences will{' '}
        <LinkButton onClick={this.props.onEditGlobalGitConfig}>
          edit your global Git config file
        </LinkButton>
        .
      </p>
    )
  }
}
