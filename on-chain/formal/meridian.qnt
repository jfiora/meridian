// Meridian as a state machine: one note, its vault, its reserve, the treasury
// and a few investors. Each action mirrors a validator rule of spec §5 (the
// guard is what the validator checks; the update is what the transaction
// does), so the invariants hold for every sequence of transactions the
// scripts accept, not only the sequences the unit tests pick.
//
// Simulate:  npx @informalsystems/quint run formal/meridian.qnt \
//              --invariant=safety --max-steps=30 --max-samples=20000
// verification/formal.mjs runs that, plus the reachability checks below.

module meridian {
  // ------------------------------------------------------------ parameters
  // Small numbers so the simulator reaches every stage, including the cap.
  pure val INVESTORS = Set("alice", "bob", "carol")
  pure val ALLOWED = Set("alice", "bob") // carol never passed KYC
  pure val ACCOUNTS = INVESTORS.union(Set("issuer"))
  pure val PRICE = 10
  pure val MAX_UNITS = 7
  pure val CAP_BPS = 11000
  pure val RESERVE_BPS = 1000
  pure val ISSUE_FEE_BPS = 150
  pure val PAYOUT_FEE_BPS = 50
  pure val BPS = 10000
  pure val SCALE = 1000000
  pure val DEADLINE = 4
  pure val HORIZON = 12
  pure val INITIAL = 500

  pure def cap(r: int): int = r * CAP_BPS / BPS
  pure def issueTotal(r: int): int = r * ISSUE_FEE_BPS / BPS

  // ----------------------------------------------------------------- state
  var stage: str // "Funding" | "Active"
  var now: int
  var sold: int
  var raised: int
  var acc: int
  var paid: int
  var vault: int // stablecoin in the vault
  var reserve: int // stablecoin in the reserve's vesting UTxO
  var treasury: int
  var wallet: str -> int
  var units: str -> int // one holding per investor
  var snapshot: str -> int

  pure val TOTAL = ACCOUNTS.size() * INITIAL

  def sumOf(m: str -> int, ks: Set[str]): int = ks.fold(0, (s, k) => s + m.get(k))
  def owed(i: str): int = units.get(i) * (acc - snapshot.get(i)) / SCALE

  action init = all {
    stage' = "Funding",
    now' = 0,
    sold' = 0,
    raised' = 0,
    acc' = 0,
    paid' = 0,
    vault' = 0,
    reserve' = 0,
    treasury' = 0,
    wallet' = ACCOUNTS.mapBy(_ => INITIAL),
    units' = INVESTORS.mapBy(_ => 0),
    snapshot' = INVESTORS.mapBy(_ => 0),
  }

  // --------------------------------------------------------------- actions

  // Buy: allow-listed, before the deadline, within max_units, pays in full.
  action buy(i: str, u: int): bool = all {
    stage == "Funding",
    now < DEADLINE,
    ALLOWED.contains(i),
    u > 0,
    sold + u <= MAX_UNITS,
    wallet.get(i) >= u * PRICE,
    wallet' = wallet.set(i, wallet.get(i) - u * PRICE),
    vault' = vault + u * PRICE,
    sold' = sold + u,
    units' = units.set(i, units.get(i) + u),
    stage' = stage, now' = now, raised' = raised, acc' = acc, paid' = paid,
    reserve' = reserve, treasury' = treasury, snapshot' = snapshot,
  }

  // CloseFunding: before the deadline, something sold; the reserve and half
  // the issue fee leave the raise, the issuer gets the rest.
  action closeFunding: bool = {
    val r = sold * PRICE
    val res = r * RESERVE_BPS / BPS
    val fee = r * ISSUE_FEE_BPS / (2 * BPS)
    all {
      stage == "Funding",
      now < DEADLINE,
      sold > 0,
      vault == r,
      stage' = "Active",
      raised' = r,
      acc' = 0,
      paid' = 0,
      vault' = 0,
      reserve' = res,
      treasury' = treasury + fee,
      wallet' = wallet.set("issuer", wallet.get("issuer") + r - res - fee),
      now' = now, sold' = sold, units' = units, snapshot' = snapshot,
    }
  }

  // Deposit (anyone; modelled as the issuer): fee to the treasury, the rest
  // to holders; reaching the cap also pays the second half of the issue fee.
  action deposit(a: int): bool = {
    val fee = a * PAYOUT_FEE_BPS / BPS
    val net = a - fee
    val tailFee = if (paid + net == cap(raised)) issueTotal(raised) - issueTotal(raised) / 2 else 0
    all {
      stage == "Active",
      a > 0,
      net > 0,
      paid + net <= cap(raised),
      wallet.get("issuer") >= a + tailFee,
      wallet' = wallet.set("issuer", wallet.get("issuer") - a - tailFee),
      treasury' = treasury + fee + tailFee,
      vault' = vault + net,
      acc' = acc + net * SCALE / sold,
      paid' = paid + net,
      stage' = stage, now' = now, sold' = sold, raised' = raised,
      reserve' = reserve, units' = units, snapshot' = snapshot,
    }
  }

  // PullReserve: vested reserve moves into the vault, never past the cap.
  // (The schedule is ContractsLibrary's; any amount it could release is
  // allowed here.)
  action pullReserve(x: int): bool = all {
    stage == "Active",
    x > 0,
    x <= reserve,
    paid + x <= cap(raised),
    reserve' = reserve - x,
    vault' = vault + x,
    acc' = acc + x * SCALE / sold,
    paid' = paid + x,
    stage' = stage, now' = now, sold' = sold, raised' = raised,
    treasury' = treasury, wallet' = wallet, units' = units, snapshot' = snapshot,
  }

  // Claim: the holder takes units × (acc − snapshot) / SCALE; snapshot := acc.
  action claim(i: str): bool = all {
    stage == "Active",
    units.get(i) > 0,
    wallet' = wallet.set(i, wallet.get(i) + owed(i)),
    vault' = vault - owed(i),
    snapshot' = snapshot.set(i, acc),
    stage' = stage, now' = now, sold' = sold, raised' = raised, acc' = acc,
    paid' = paid, reserve' = reserve, treasury' = treasury, units' = units,
  }

  // Refund: the raise was never closed; after the deadline each holder takes
  // back what they paid and their units are burned.
  action refund(i: str): bool = all {
    stage == "Funding",
    now >= DEADLINE,
    units.get(i) > 0,
    wallet' = wallet.set(i, wallet.get(i) + units.get(i) * PRICE),
    vault' = vault - units.get(i) * PRICE,
    sold' = sold - units.get(i),
    units' = units.set(i, 0),
    stage' = stage, now' = now, raised' = raised, acc' = acc, paid' = paid,
    reserve' = reserve, treasury' = treasury, snapshot' = snapshot,
  }

  // Transfer (CIP-113): a whole holding to an allow-listed investor without
  // one, snapshot copied verbatim.
  action transfer(i: str, j: str): bool = all {
    i != j,
    units.get(i) > 0,
    units.get(j) == 0,
    ALLOWED.contains(j),
    units' = units.set(j, units.get(i)).set(i, 0),
    snapshot' = snapshot.set(j, snapshot.get(i)),
    stage' = stage, now' = now, sold' = sold, raised' = raised, acc' = acc,
    paid' = paid, vault' = vault, reserve' = reserve, treasury' = treasury,
    wallet' = wallet,
  }

  action tick: bool = all {
    now < HORIZON,
    now' = now + 1,
    stage' = stage, sold' = sold, raised' = raised, acc' = acc, paid' = paid,
    vault' = vault, reserve' = reserve, treasury' = treasury, wallet' = wallet,
    units' = units, snapshot' = snapshot,
  }

  action step = {
    nondet i = INVESTORS.oneOf()
    nondet j = INVESTORS.oneOf()
    nondet u = 1.to(4).oneOf()
    nondet a = 1.to(40).oneOf()
    nondet x = 1.to(8).oneOf()
    any {
      buy(i, u),
      closeFunding,
      deposit(a),
      pullReserve(x),
      claim(i),
      refund(i),
      transfer(i, j),
      tick,
    }
  }

  // ------------------------------------------------------------ invariants

  // I3: no value is created or destroyed; every stablecoin is somewhere.
  val conservation = sumOf(wallet, ACCOUNTS) + vault + reserve + treasury == TOTAL

  // I5: investors never receive more than the cap.
  val paidWithinCap = stage == "Active" implies paid <= cap(raised)

  // I2: units outstanding equal units sold.
  val unitsMatchSold = sumOf(units, INVESTORS) == sold

  // The vault can always pay every holder what they are owed right now
  // (rounding dust stays in the vault, never the other way round).
  val vaultSolvent = vault >= INVESTORS.fold(0, (s, i) => s + owed(i))

  // An unclosed raise can always be refunded in full: no funds stuck.
  val exitAvailable = stage == "Funding" implies vault == sold * PRICE

  // I4: a snapshot never runs ahead of the accumulator.
  val snapshotsBehind = INVESTORS.forall(i => snapshot.get(i) <= acc)

  // Compliance: only allow-listed investors ever hold units.
  val nobodyElse = INVESTORS.forall(i => units.get(i) > 0 implies ALLOWED.contains(i))

  // Nothing is ever negative.
  val nonNegative = and {
    vault >= 0, reserve >= 0, treasury >= 0, paid >= 0,
    ACCOUNTS.forall(k => wallet.get(k) >= 0),
  }

  val safety = and {
    conservation, paidWithinCap, unitsMatchSold, vaultSolvent,
    exitAvailable, snapshotsBehind, nobodyElse, nonNegative,
  }

  // ---------------------------------------------------- reachability checks
  // Each of these must be VIOLATED by the simulator: a trace that reaches the
  // state proves the model gets there, so `safety` is not vacuously true.
  val neverRepaid = not(stage == "Active" and paid == cap(raised))
  val neverClaimed = INVESTORS.forall(i => snapshot.get(i) == 0)
  val neverPulled = not(stage == "Active" and reserve < raised * RESERVE_BPS / BPS)
}
