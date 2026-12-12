use cardano/transaction.{OutputReference, Transaction, find_input}
use kroniq/types.{Action, Claim}
use kroniq/validation

validator claims {
  spend(
    datum: Option<Claim>,
    action: Action,
    reference: OutputReference,
    tx: Transaction,
  ) {
    expect Some(claim) = datum
    expect Some(input) = find_input(tx.inputs, reference)
    validation.transition(claim, action, reference, input.output, tx)
  }

  else(_) {
    fail
  }
}
