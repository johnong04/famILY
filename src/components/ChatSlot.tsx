import { Money } from "./ui/Money";
import { Chip } from "./ui/Chip";
import { Icon } from "./ui/Icon";

/**
 * PLACEHOLDER for slice s1: static sample turn matching comp B. Slice s2 replaces the body with the live chat
 * (fetch /api/chat) and keeps this 392px slot and its class names.
 */
export function ChatSlot() {
  return (
    <section className="chat" aria-label="Chat with Mak Aminah's assistant">
      <div className="word">fam<em>ILY</em></div>
      <div className="who"><span className="dot" aria-hidden="true" />Mak Aminah&apos;s assistant</div>
      <div className="feed">
        <div className="me">Pay my TNB bill</div>
        <p className="ag">Your TNB bill is <u>RM142.00</u>, up 40%. I will not pay it until Ethan has looked.</p>
        <div className="intent">
          <div className="r"><span>Paying</span>Tenaga Nasional</div>
          <div className="r"><span>Amount</span><Money sen={14200} /></div>
          <div className="r"><span>For</span>October electricity</div>
          <div className="r"><Chip tone="hold">Waiting for Ethan</Chip></div>
        </div>
      </div>
      <div className="quick">
        <button type="button">Pay my TNB bill</button>
        <button type="button">Send Ethan RM300</button>
      </div>
      <label className="input">
        <input type="text" placeholder="Type here" aria-label="Message" />
        <span className="send" role="img" aria-label="Send"><Icon name="send" /></span>
      </label>
    </section>
  );
}
