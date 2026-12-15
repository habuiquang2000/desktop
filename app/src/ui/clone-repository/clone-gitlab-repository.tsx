import * as React from 'react'
import { DialogContent } from '../dialog'
import { TextBox } from '../lib/text-box'
import { Row } from '../lib/row'
import { Button } from '../lib/button'
import { LinkButton } from '../lib/link-button'
import {
  IGenericGitAccountSummary,
  findGitHostPreset,
  listGenericGitAccounts,
  GitLabPresetId,
  GitLabSelfManagedPresetId,
} from '../../lib/generic-git-auth'
import {
  IGitLabProject,
  fetchGitLabProjects,
  filterGitLabProjects,
} from '../../lib/gitlab-api'

/** The saved GitLab accounts (gitlab.com and self-managed). */
export function listGitLabAccounts(): ReadonlyArray<IGenericGitAccountSummary> {
  return listGenericGitAccounts().filter(a => {
    const id = findGitHostPreset(a.endpoint)?.id
    return id === GitLabPresetId || id === GitLabSelfManagedPresetId
  })
}

interface IGitLabProjectButtonProps {
  readonly project: IGitLabProject
  readonly selected: boolean
  readonly onSelected: (url: string) => void
}

class GitLabProjectButton extends React.PureComponent<IGitLabProjectButtonProps> {
  private onClick = () => {
    this.props.onSelected(this.props.project.httpUrlToRepo)
  }

  public render() {
    const { project, selected } = this.props
    return (
      <button
        type="button"
        aria-pressed={selected}
        onClick={this.onClick}
        style={{
          width: '100%',
          textAlign: 'left',
          padding: '6px 8px',
          background: selected
            ? 'var(--list-item-selected-background-color, #0366d6)'
            : 'transparent',
          color: 'inherit',
          border: 'none',
          cursor: 'pointer',
        }}
      >
        {project.pathWithNamespace}
      </button>
    )
  }
}

interface ICloneGitLabRepositoryProps {
  /** The clone URL of the selected project, or '' */
  readonly url: string
  readonly path: string
  readonly onPathChanged: (path: string) => void
  readonly onUrlChanged: (url: string) => void
  readonly onChooseDirectory: () => Promise<string | undefined>
  readonly onSignInToGitHost: () => void
}

interface ICloneGitLabRepositoryState {
  readonly accounts: ReadonlyArray<IGenericGitAccountSummary>
  readonly selectedIndex: number
  readonly projects: ReadonlyArray<IGitLabProject> | null
  readonly loading: boolean
  readonly error: string | null
  readonly filterText: string
}

/** The Clone dialog's GitLab tab: browse and pick a GitLab project. */
export class CloneGitLabRepository extends React.Component<
  ICloneGitLabRepositoryProps,
  ICloneGitLabRepositoryState
> {
  private requestId = 0

  public constructor(props: ICloneGitLabRepositoryProps) {
    super(props)
    this.state = {
      accounts: listGitLabAccounts(),
      selectedIndex: 0,
      projects: null,
      loading: false,
      error: null,
      filterText: '',
    }
  }

  public componentDidMount() {
    this.loadProjects()
  }

  public componentWillUnmount() {
    this.requestId++
  }

  private loadProjects = async () => {
    const account = this.state.accounts[this.state.selectedIndex]
    if (account === undefined) {
      return
    }

    const id = ++this.requestId
    this.setState({ loading: true, error: null })
    try {
      const projects = await fetchGitLabProjects(
        account.endpoint,
        account.username
      )
      if (id === this.requestId) {
        this.setState({ projects, loading: false })
      }
    } catch (e) {
      if (id === this.requestId) {
        this.setState({
          projects: null,
          loading: false,
          error: e instanceof Error ? e.message : String(e),
        })
      }
    }
  }

  private onRefresh = () => {
    const accounts = listGitLabAccounts()
    const selectedIndex = Math.min(this.state.selectedIndex, accounts.length)
    this.setState({ accounts, selectedIndex }, this.loadProjects)
  }

  private onAccountChanged = (e: React.ChangeEvent<HTMLSelectElement>) => {
    this.props.onUrlChanged('')
    this.setState(
      { selectedIndex: parseInt(e.currentTarget.value, 10), projects: null },
      this.loadProjects
    )
  }

  private onFilterChanged = (filterText: string) => {
    this.setState({ filterText })
  }

  private renderList() {
    const { projects, loading, error, filterText } = this.state
    if (error !== null) {
      return <div className="gitlab-projects-message">{error}</div>
    }
    if (projects === null) {
      return (
        <div className="gitlab-projects-message">
          {loading ? 'Loading projects…' : ''}
        </div>
      )
    }

    const visible = filterGitLabProjects(projects, filterText)
    if (visible.length === 0) {
      return <div className="gitlab-projects-message">No projects found.</div>
    }

    return (
      <ul
        className="gitlab-projects-list"
        aria-label="GitLab projects"
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          height: 200,
          overflowY: 'auto',
        }}
      >
        {visible.map(p => (
          <li key={p.id}>
            <GitLabProjectButton
              project={p}
              selected={p.httpUrlToRepo === this.props.url}
              onSelected={this.props.onUrlChanged}
            />
          </li>
        ))}
      </ul>
    )
  }

  public render() {
    const { accounts, selectedIndex, loading } = this.state

    if (accounts.length === 0) {
      return (
        <DialogContent className="clone-gitlab-repository-content">
          <Row>
            <div>
              <p>Sign in to GitLab to browse and clone your projects.</p>
              <Button onClick={this.props.onSignInToGitHost}>
                Sign in to GitLab
              </Button>{' '}
              <LinkButton onClick={this.onRefresh}>
                I already signed in
              </LinkButton>
            </div>
          </Row>
        </DialogContent>
      )
    }

    return (
      <DialogContent className="clone-gitlab-repository-content">
        <Row>
          <select
            aria-label="GitLab account"
            value={selectedIndex}
            onChange={this.onAccountChanged}
            style={{ flexGrow: 1 }}
          >
            {accounts.map((a, i) => (
              <option key={`${a.endpoint}/${a.username}`} value={i}>
                {a.username} @ {a.endpoint}
              </option>
            ))}
          </select>
          <Button onClick={this.onRefresh} disabled={loading}>
            Refresh
          </Button>
        </Row>
        <Row>
          <TextBox
            placeholder="Filter your projects"
            value={this.state.filterText}
            onValueChanged={this.onFilterChanged}
            autoFocus={true}
          />
        </Row>
        <Row>{this.renderList()}</Row>
        <Row className="local-path-field">
          <TextBox
            value={this.props.path}
            label={__DARWIN__ ? 'Local Path' : 'Local path'}
            placeholder="repository path"
            onValueChanged={this.props.onPathChanged}
          />
          <Button onClick={this.props.onChooseDirectory}>Choose…</Button>
        </Row>
        <Row>
          <LinkButton onClick={this.props.onSignInToGitHost}>
            Add another GitLab account
          </LinkButton>
        </Row>
      </DialogContent>
    )
  }
}
