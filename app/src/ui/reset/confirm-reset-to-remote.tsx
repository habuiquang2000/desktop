import * as React from 'react'
import { Dialog, DialogContent, DialogFooter } from '../dialog'
import { Repository } from '../../models/repository'
import { Dispatcher } from '../dispatcher'
import { Row } from '../lib/row'
import { OkCancelButtonGroup } from '../dialog/ok-cancel-button-group'

interface IConfirmResetToRemoteProps {
  readonly dispatcher: Dispatcher
  readonly repository: Repository
  readonly remoteName: string
  readonly branchName: string
  readonly onDismissed: () => void
}

interface IConfirmResetToRemoteState {
  readonly isResetting: boolean
}

/**
 * Dialog to confirm resetting a local branch to match the remote branch.
 */
export class ConfirmResetToRemoteDialog extends React.Component<
  IConfirmResetToRemoteProps,
  IConfirmResetToRemoteState
> {
  public constructor(props: IConfirmResetToRemoteProps) {
    super(props)
    this.state = { isResetting: false }
  }

  public render() {
    const { remoteName, branchName } = this.props
    const title = __DARWIN__
      ? `Reset to ${remoteName}?`
      : `Reset to ${remoteName}?`

    return (
      <Dialog
        id="confirm-reset-to-remote"
        type="warning"
        title={title}
        loading={this.state.isResetting}
        disabled={this.state.isResetting}
        onSubmit={this.onSubmit}
        onDismissed={this.props.onDismissed}
        ariaDescribedBy="confirm-reset-to-remote-desc"
        role="alertdialog"
      >
        <DialogContent>
          <Row id="confirm-reset-to-remote-desc">
            Resetting this branch will discard any local commits and changes on{' '}
            <strong>{branchName}</strong> and force it to match{' '}
            <strong>
              {remoteName}/{branchName}
            </strong>
            .
          </Row>
          <Row>
            Any commits not pushed to {remoteName} will be lost. Are you sure
            you want to continue?
          </Row>
        </DialogContent>
        <DialogFooter>
          <OkCancelButtonGroup
            destructive={true}
            okButtonText="Reset to Remote"
          />
        </DialogFooter>
      </Dialog>
    )
  }

  private onSubmit = async () => {
    this.setState({ isResetting: true })
    try {
      await this.props.dispatcher.resetToRemote(
        this.props.repository,
        this.props.remoteName,
        this.props.branchName
      )
      this.props.onDismissed()
    } finally {
      this.setState({ isResetting: false })
    }
  }
}
