import Foundation
import Capacitor
import StoreKit

/// The one-time purchases, through the App Store (StoreKit 2) and nothing else. The iPhone's twin of
/// LifeIsBilling.java, with the same plugin name, the same two calls and the same answers. Two products:
///
///   unlock_life_is  "Unlock Life Is": unlocks Life Is on this phone.
///   add_windows     "Add the Windows version": lets the phone make a code for one Windows PC
///                   (frontend/src/device/pcCode.js). PAUSED (Dec 15, 2026): nothing offers it and it is
///                   not in the StoreKit file. The code below stays so it can come back.
///
/// Both are non-consumable. Two calls reach the pages (frontend/src/device/unlock.js):
///
///   buy({ product })   "unlock" or "windows". Opens the App Store's own purchase sheet and answers
///                      { purchased: true } (or false if the person backed out or it is still pending).
///   query({ restore }) asks the App Store which purchases this Apple account holds, for "Restore my purchase"
///                      and the quiet re-check. Answers { purchased, windows }. With restore: true it first asks
///                      the App Store to sync (AppStore.sync(), which may ask the person to sign in).
///                      A refunded purchase carries a revocation date and is not counted, so its answer turns
///                      false and the pages lock again.
///
/// If the App Store cannot be reached, the call is rejected (never answered false), so the pages keep what they
/// last knew. No server of ours is involved, and nothing about the person is sent by this code.
///
/// Not compiled or run yet (no Mac was available when this was written). See docs/iphone.md.
@objc(LifeIsBilling)
public class LifeIsBilling: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LifeIsBilling"
    public let jsName = "LifeIsBilling"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "query", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "buy", returnType: CAPPluginReturnPromise),
    ]

    /// The products' ids in App Store Connect (the same ids as in Google Play Console).
    static let unlockId = "unlock_life_is"
    static let windowsId = "add_windows"

    /// True while a purchase sheet is open (Android's waitingToBuy).
    private var buying = false
    private var updates: Task<Void, Never>?

    public override func load() {
        // Purchases that finish later (a parent approving, a slow payment) and refunds arrive here. Every one is
        // finished, so the App Store stops offering it again. The pages read the result on their next quiet check.
        updates = Task.detached {
            for await update in Transaction.updates {
                if case .verified(let transaction) = update {
                    await transaction.finish()
                }
            }
        }
    }

    deinit {
        updates?.cancel()
    }

    @objc func query(_ call: CAPPluginCall) {
        let restore = call.getBool("restore") ?? false
        Task {
            if restore {
                do {
                    try await AppStore.sync()
                } catch StoreKitError.userCancelled {
                    // The person declined to sign in; what this device already holds still counts below.
                } catch {
                    call.reject("The App Store could not be reached just now.")
                    return
                }
            }
            let owned = await self.ownedProducts()
            call.resolve([
                "purchased": owned.contains(LifeIsBilling.unlockId),
                "windows": owned.contains(LifeIsBilling.windowsId),
            ])
        }
    }

    @objc func buy(_ call: CAPPluginCall) {
        let wanted = (call.getString("product") ?? "unlock") == "windows" ? LifeIsBilling.windowsId : LifeIsBilling.unlockId
        if buying {
            call.reject("A purchase is already open.")
            return
        }
        buying = true
        Task {
            defer { self.buying = false }
            // Already owned (a second phone, or a reinstall): answer yes without a second charge.
            if await self.ownedProducts().contains(wanted) {
                call.resolve(["purchased": true])
                return
            }
            let products: [Product]
            do {
                products = try await Product.products(for: [wanted])
            } catch {
                call.reject("The App Store could not be reached just now.")
                return
            }
            guard let product = products.first else {
                call.reject("The App Store does not list this purchase yet.")
                return
            }
            do {
                switch try await product.purchase() {
                case .success(let verification):
                    guard case .verified(let transaction) = verification else {
                        call.reject("The purchase did not go through.")
                        return
                    }
                    await transaction.finish()
                    call.resolve(["purchased": transaction.revocationDate == nil])
                case .userCancelled:
                    call.resolve(["purchased": false])
                case .pending:
                    // Waiting for approval (for example, Ask to Buy): not bought yet.
                    call.resolve(["purchased": false])
                @unknown default:
                    call.reject("The purchase did not go through.")
                }
            } catch StoreKitError.userCancelled {
                call.resolve(["purchased": false])
            } catch {
                call.reject("The purchase did not go through.")
            }
        }
    }

    /// Which of our products this Apple account holds right now. A refunded or revoked purchase is not listed.
    private func ownedProducts() async -> Set<String> {
        var owned = Set<String>()
        for await entitlement in Transaction.currentEntitlements {
            guard case .verified(let transaction) = entitlement else { continue }
            if transaction.revocationDate != nil { continue }
            if transaction.productID == LifeIsBilling.unlockId || transaction.productID == LifeIsBilling.windowsId {
                owned.insert(transaction.productID)
            }
        }
        return owned
    }
}
