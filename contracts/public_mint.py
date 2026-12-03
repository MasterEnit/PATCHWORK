"""PATCHWORK permit-gated public-mint FA2 NFT contract.

Anyone can call `mint`, but only permits signed by the configured verifier can
create a token. The permit binds the owner, verified burn hash, metadata URI,
PNG hash, one-use nonce and expiry.
"""

import smartpy as sp
from smartpy.templates import fa2_lib as fa2

main = fa2.main


@sp.module
def patchwork():
    import main

    permit_type: type = sp.record(
        owner=sp.address,
        burn_hash=sp.string,
        metadata_uri=sp.bytes,
        image_hash=sp.bytes,
        nonce=sp.nat,
        expires_at=sp.timestamp,
    ).layout(("owner", ("burn_hash", ("metadata_uri", ("image_hash", ("nonce", "expires_at"))))))

    mint_params_type: type = sp.record(
        permit=permit_type,
        signature=sp.signature,
    ).layout(("permit", "signature"))

    class PublicMintFA2(main.Nft):
        def __init__(self, verifier, contract_metadata):
            main.Nft.__init__(self, contract_metadata, {}, [])
            self.data.verifier = verifier
            self.data.used_nonces = sp.cast(
                sp.big_map(), sp.big_map[sp.nat, sp.bool]
            )
            self.data.used_burns = sp.cast(
                sp.big_map(), sp.big_map[sp.string, sp.bool]
            )

        @sp.entrypoint
        def mint(self, params):
            sp.cast(params, mint_params_type)
            permit = params.permit

            assert sp.sender == permit.owner, "PERMIT_OWNER_ONLY"
            assert sp.now <= permit.expires_at, "PERMIT_EXPIRED"
            assert not self.data.used_nonces.contains(permit.nonce), "PERMIT_ALREADY_USED"
            assert not self.data.used_burns.contains(permit.burn_hash), "BURN_ALREADY_MINTED"
            assert sp.check_signature(
                self.data.verifier,
                params.signature,
                sp.pack(permit),
            ), "INVALID_PATCHWORK_PERMIT"

            token_id = self.data.next_token_id
            self.data.ledger[token_id] = permit.owner
            token_info = sp.cast(
                {"": permit.metadata_uri},
                sp.map[sp.string, sp.bytes],
            )
            self.data.token_metadata[token_id] = sp.record(
                token_id=token_id,
                token_info=token_info,
            )
            self.data.next_token_id += 1
            self.data.used_nonces[permit.nonce] = True
            self.data.used_burns[permit.burn_hash] = True


@sp.add_test()
def compile_contract():
    scenario = sp.test_scenario("PATCHWORK public mint contract", patchwork)
    verifier_key = sp.key("edpku7miuPXCa1eavFjEGcegDsUWWGPxTku5n42v7j8LTkMBKpXfyH")
    contract_metadata = sp.scenario_utils.metadata_of_url(
        "https://masterenit.github.io/PATCHWORK/patchwork-contract-metadata.json"
    )
    scenario += patchwork.PublicMintFA2(verifier_key, contract_metadata)
