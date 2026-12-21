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
///   trial_14_days   "14-day Trial": free (price $0). Claiming it starts the 14-day trial on the iPhone, the way
///                   Apple's guideline 3.1.1 describes for an app sold with one purchase. The day it was claimed is
///                   the day the trial began, and the App Store keeps it, so a reinstall cannot start a new trial.
///
/// Both are non-consumable. Two calls reach the pages (frontend/src/device/unlock.js):
///
///   buy({ product })   "unlock", "trial" or "windows". Opens the App Store's own purchase sheet and answers
///                      { purchased: true } (or false if the person backed out or it is still pending).
///   query({ restore }) asks the App Store which purchases this Apple account holds, for "Restore my purchase"
///                      and the quiet re-check. Answers { purchased, windows, trial }, where trial is the
///                      day the free trial item was claimed (ISO 8601 text), or null. With restore: true it first asks
///                      the App Store to sync (AppStore.sync(), which may ask the person to sign in).
///                      A refunded purchase carries a revocation date and is not counted, so its answer turns
///                      false and the pages lock again.
///
/// If the App Store cannot be reached, the call is rejected (never answered false), so the pages keep what they
/// last knew. No server of ours is involved, and nothing about the person is sent by this code.
///
/// Compiled by the cloud build since Dec 15, 2026, and tried on a phone through TestFlight. The trial item (added
/// Dec 21) has not been run yet. See docs/iphone.md.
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
    static let trialId = "trial_14_days"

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
            var answer: [String: Any] = [
                "purchased": owned.keys.contains(LifeIsBilling.unlockId),
                "windows": owned.keys.contains(LifeIsBilling.windowsId),
                "trial": NSNull(),
            ]
            if let claimed = owned[LifeIsBilling.trialId] {
                answer["trial"] = ISO8601DateFormatter().string(from: claimed)
            }
            call.resolve(answer)
        }
    }

    @objc func buy(_ call: CAPPluginCall) {
        let asked = call.getString("product") ?? "unlock"
        let wanted = asked == "windows" ? LifeIsBilling.windowsId : asked == "trial" ? LifeIsBilling.trialId : LifeIsBilling.unlockId
        if buying {
            call.reject("A purchase is already open.")
            return
        }
        buying = true
        Task {
            defer { self.buying = false }
            // Already owned (a second phone, or a reinstall): answer yes without a second charge.
            if await self.ownedProducts().keys.contains(wanted) {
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

    /// Which of our products this Apple account holds right now, each with the day it was bought (for the trial
    /// item, the day the trial began). A refunded or revoked purchase is not listed.
    private func ownedProducts() async -> [String: Date] {
        var owned = [String: Date]()
        let ours: Set<String> = [LifeIsBilling.unlockId, LifeIsBilling.windowsId, LifeIsBilling.trialId]
        for await entitlement in Transaction.currentEntitlements {
            guard case .verified(let transaction) = entitlement else { continue }
            if transaction.revocationDate != nil { continue }
            if ours.contains(transaction.productID) {
                let earlier = owned[transaction.productID].map { min($0, transaction.originalPurchaseDate) }
                owned[transaction.productID] = earlier ?? transaction.originalPurchaseDate
            }
        }
        return owned
    }
}
