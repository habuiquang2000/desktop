import React from 'react'
import { Button } from '../lib/button'
import { Octicon, OcticonSymbol, syncClockwise } from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import { Account, isSameAccount } from '../../models/account'
import {
  Repository,
  getRepositoryAccountIdentity,
} from '../../models/repository'
import {
  DropdownItem,
  DropdownItemClassName,
  DropdownItemType,
  forcePushIcon,
} from './push-pull-button'

interface IPushPullButtonDropDownProps {
  readonly itemTypes: ReadonlyArray<DropdownItemType>
  /** The name of the remote. */
  readonly remoteName: string | null

  /** Will the app prompt the user to confirm a force push? */
  readonly askForConfirmationOnForcePush: boolean

  readonly fetch: () => void
  readonly fetchAndPull: () => void
  readonly mergeFromRemote: () => void
  readonly resetToRemote: () => void
  readonly forcePushWithLease: () => void

  /** The current repository, used to show and set the default push account. */
  readonly repository?: Repository

  /** The signed-in accounts available to set as the default push account. */
  readonly accounts?: ReadonlyArray<Account>

  /**
   * Set the repository's default account used for pushing. `login` is null to
   * clear the assignment. When omitted the account section is not rendered.
   */
  readonly onSetDefaultAccount?: (login: string | null) => void
}

interface IPushPullAccountItemProps {
  readonly icon: OcticonSymbol
  readonly title: string
  readonly detail?: string
  readonly checked: boolean
  readonly login: string | null
  readonly onSelect: (login: string | null) => void
}

class PushPullAccountItem extends React.Component<IPushPullAccountItemProps> {
  private onClick = () => {
    if (!this.props.checked) {
      this.props.onSelect(this.props.login)
    }
  }

  public render() {
    const { icon, title, detail, checked } = this.props
    return (
      <Button
        className={`${DropdownItemClassName} push-pull-account-item`}
        onClick={this.onClick}
        ariaPressed={checked}
      >
        <Octicon symbol={icon} />
        <div className="text-container">
          <div className="title">{title}</div>
          {detail !== undefined && <div className="detail">{detail}</div>}
        </div>
        {checked && <Octicon className="check" symbol={octicons.check} />}
      </Button>
    )
  }
}

export class PushPullButtonDropDown extends React.Component<IPushPullButtonDropDownProps> {
  private buttonsContainerRef: HTMLDivElement | null = null

  public componentDidMount() {
    window.addEventListener('keydown', this.onDropdownKeyDown)
  }

  public componentWillUnmount() {
    window.removeEventListener('keydown', this.onDropdownKeyDown)
  }

  private onButtonsContainerRef = (ref: HTMLDivElement | null) => {
    this.buttonsContainerRef = ref
  }

  private onDropdownKeyDown = (event: KeyboardEvent) => {
    // Allow using Up and Down arrow keys to navigate the dropdown items
    // (equivalent to Tab and Shift+Tab)
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return
    }

    event.preventDefault()
    const items = this.buttonsContainerRef?.querySelectorAll<HTMLElement>(
      `.${DropdownItemClassName}`
    )

    if (items === undefined) {
      return
    }

    const focusedItem =
      this.buttonsContainerRef?.querySelector<HTMLElement>(':focus')
    if (!focusedItem) {
      return
    }

    const focusedIndex = Array.from(items).indexOf(focusedItem)
    const nextIndex =
      event.key === 'ArrowDown' ? focusedIndex + 1 : focusedIndex - 1
    // http://javascript.about.com/od/problemsolving/a/modulobug.htm
    const nextItem = items[(nextIndex + items.length) % items.length]
    nextItem?.focus()
  }

  private getDropdownItemWithType(type: DropdownItemType): DropdownItem {
    const { remoteName } = this.props

    switch (type) {
      case DropdownItemType.Fetch:
        return {
          title: `Fetch ${remoteName}`,
          description: `Fetch the latest changes from ${remoteName}`,
          action: this.props.fetch,
          icon: syncClockwise,
        }
      case DropdownItemType.FetchAndPull:
        return {
          title: `Fetch & Pull ${remoteName}`,
          description: `Fetch changes from ${remoteName} and update the current branch`,
          action: this.props.fetchAndPull,
          icon: octicons.arrowDown,
        }
      case DropdownItemType.MergeFromRemote:
        return {
          title: `Merge from ${remoteName}`,
          description: `Merge ${remoteName} branch into current branch`,
          action: this.props.mergeFromRemote,
          icon: octicons.gitMerge,
        }
      case DropdownItemType.ResetToRemote:
        return {
          title: `Reset to ${remoteName}`,
          description: (
            <>
              Discard local commits and reset branch to match {remoteName}
              <div className="warning">
                <span className="warning-title">Warning:</span> Will overwrite
                local commits on this branch.
              </div>
            </>
          ),
          action: this.props.resetToRemote,
          icon: octicons.history,
        }
      case DropdownItemType.ForcePush: {
        const forcePushWarning = this.props
          .askForConfirmationOnForcePush ? null : (
          <div className="warning">
            <span className="warning-title">Warning:</span> A force push will
            rewrite history on the remote. Any collaborators working on this
            branch will need to reset their own local branch to match the
            history of the remote.
          </div>
        )
        return {
          title: `Force push ${remoteName}`,
          description: (
            <>
              Overwrite any changes on {remoteName} with your local changes
              {forcePushWarning}
            </>
          ),
          action: this.props.forcePushWithLease,
          icon: forcePushIcon,
        }
      }
    }
  }

  public renderDropdownItem = (type: DropdownItemType) => {
    const item = this.getDropdownItemWithType(type)
    return (
      <Button
        className={DropdownItemClassName}
        key={type}
        onClick={item.action}
      >
        <Octicon symbol={item.icon} />
        <div className="text-container">
          <div className="title">{item.title}</div>
          <div className="detail">{item.description}</div>
        </div>
      </Button>
    )
  }

  /**
   * Render a "Default account" section listing signed-in accounts on the
   * repository's endpoint so the user can pick which account is used for
   * pushing (and GitHub API requests / HTTPS authentication). The currently
   * assigned account is checked; an assigned-but-signed-out account is shown
   * disabled. A "None (unassigned)" entry clears the assignment.
   */
  private renderDefaultAccountSection(): JSX.Element | null {
    const { repository, accounts, onSetDefaultAccount } = this.props
    if (
      repository === undefined ||
      onSetDefaultAccount === undefined ||
      repository.gitHubRepository === null
    ) {
      return null
    }

    const endpoint = repository.gitHubRepository.endpoint
    const eligible = (accounts ?? []).filter(a => a.endpoint === endpoint)
    const assigned = getRepositoryAccountIdentity(repository)
    const signedOut =
      assigned !== null && !eligible.some(a => isSameAccount(a, assigned))

    // Nothing to choose between when no account is signed in on this endpoint.
    if (eligible.length === 0 && !signedOut) {
      return null
    }

    return (
      <div className="push-pull-account-section">
        <div className="push-pull-account-header">
          <Octicon symbol={octicons.person} />
          <span className="title">Default push account</span>
        </div>
        <div className="push-pull-account-description">
          Account used for pushing to {this.props.remoteName ?? 'the remote'}{' '}
          and GitHub API requests. Does not change your Git author name or
          email.
        </div>
        <div className="push-pull-account-list">
          <PushPullAccountItem
            key="unassigned"
            icon={octicons.circleSlash}
            title="None (unassigned)"
            detail="Choose an account each time you push"
            checked={assigned === null}
            login={null}
            onSelect={onSetDefaultAccount}
          />
          {signedOut && assigned !== null && (
            <Button
              className={`${DropdownItemClassName} push-pull-account-item`}
              disabled={true}
              ariaPressed={true}
            >
              <Octicon symbol={octicons.person} />
              <div className="text-container">
                <div className="title">@{assigned.login}</div>
                <div className="detail">Signed out</div>
              </div>
              <Octicon className="check" symbol={octicons.check} />
            </Button>
          )}
          {eligible.map(account => (
            <PushPullAccountItem
              key={`${account.endpoint}/${account.login}`}
              icon={octicons.person}
              title={`@${account.login}`}
              detail={account.name.length > 0 ? account.name : undefined}
              checked={isSameAccount(account, assigned)}
              login={account.login}
              onSelect={onSetDefaultAccount}
            />
          ))}
        </div>
      </div>
    )
  }

  public render() {
    const { itemTypes } = this.props
    return (
      <div className="push-pull-dropdown" ref={this.onButtonsContainerRef}>
        {itemTypes.map(this.renderDropdownItem)}
        {this.renderDefaultAccountSection()}
      </div>
    )
  }
}
