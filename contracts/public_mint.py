"""PATCHWORK Shadownet permit-gated public FA2 NFT collection.

Anyone may submit `mint`, but the contract accepts only a PATCHWORK verifier
signature. It binds the recipient, confirmed burn operation, metadata URI,
image hash, one-use nonce and expiry. The consumed burn hash prevents another
validly signed permit from minting a duplicate from the same burn.

Originate this as a new Shadownet collection. Do not use the existing Objkt
factory collection, whose mint entrypoint is administrator-only.
"""

import os
import smartpy as sp

FA2 = sp.io.import_script_from_url("https://smartpy.io/templates/fa2_lib.py")

permit_type = sp.record(
    owner=sp.address,
    burn_hash=sp.string,
    metadata_uri=sp.string,
    image_hash=sp.bytes,
    nonce=sp.nat,
    expires_at=sp.timestamp,
).layout(("owner", ("burn_hash", ("metadata_uri", ("image_hash", ("nonce", "expires_at"))))))

mint_params_type = sp.record(permit=permit_type, signature=sp.signature).layout(("permit", "signature"))


class PublicMintFA2(FA2.Fa2Nft):
    def __init__(self, verifier, **kwargs):
        FA2.Fa2Nft.__init__(self, **kwargs)
        self.data.verifier = verifier
        self.data.used_nonces = sp.cast(sp.big_map(), sp.big_map[sp.nat, sp.bool])
        self.data.used_burns = sp.cast(sp.big_map(), sp.big_map[sp.string, sp.bool])

    @sp.entrypoint
    def mint(self, params):
        sp.cast(params, mint_params_type)
        permit = params.permit
        assert sp.sender == permit.owner, "PERMIT_OWNER_ONLY"
        assert sp.now <= permit.expires_at, "PERMIT_EXPIRED"
        assert not self.data.used_nonces.contains(permit.nonce), "PERMIT_ALREADY_USED"
        assert not self.data.used_burns.contains(permit.burn_hash), "BURN_ALREADY_MINTED"
        assert sp.check_signature(self.data.verifier, params.signature, sp.pack(permit)), "INVALID_PATCHWORK_PERMIT"

        token_id = self.data.next_token_id
        self.data.ledger[token_id] = permit.owner
        token_info = sp.map({"": sp.utils.bytes_of_string(permit.metadata_uri)})
        self.data.token_metadata[token_id] = sp.record(token_id=token_id, token_info=token_info)
        self.data.next_token_id += 1
        self.data.used_nonces[permit.nonce] = True
        self.data.used_burns[permit.burn_hash] = True


@sp.add_test(name="PATCHWORK public mint contract")
def compile_contract():
    scenario = sp.test_scenario()
    configured_public_key = os.environ.get("PATCHWORK_PERMIT_PUBLIC_KEY")
    verifier_key = sp.key(configured_public_key) if configured_public_key else sp.test_account("PATCHWORK permit verifier").public_key
    scenario += PublicMintFA2(
        verifier=verifier_key,
        metadata=sp.utils.metadata_of_url("https://masterenit.github.io/PATCHWORK/patchwork-contract-metadata.json"),
    )
