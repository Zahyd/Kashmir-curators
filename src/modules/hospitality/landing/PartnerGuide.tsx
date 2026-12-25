import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, BadgeCheck, BedDouble, BookOpen, Building2, CalendarCheck, Wallet } from 'lucide-react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Landscape } from '@/components/marketplace/ValleyScenes';
import { PartnerLink, type PartnerAccess } from './PartnerNavigation';

const steps = [
  { title: 'Register your property', icon: Building2, photo: 'riverside', widths: [640, 1280, 1920],
    detail: 'Choose your property category, enter the business name and location, and add the person who will handle enquiries.' },
  { title: 'Verify your business', icon: BadgeCheck, photo: 'lounge', widths: [640, 1280, 1920],
    detail: 'The partner team reviews your application. Check its status in the partner hub and update details if requested.' },
  { title: 'Set up rooms and tariffs', icon: BedDouble, photo: 'moored', widths: [640, 1280],
    detail: 'Add room categories, capacity and base prices. With CRS access, your team can manage seasonal rates and room readiness.' },
  { title: 'Publish your listing', icon: BookOpen, photo: 'meadow', widths: [640, 1280, 1920],
    detail: 'Add photographs and describe what the stay includes. Once approved and active, a public listing can appear in marketplace searches.' },
  { title: 'Confirm a reservation', icon: CalendarCheck, photo: 'twilight', widths: [640, 1280, 1920],
    detail: 'Review the request, check the dates and confirm the rooms with your property reference. If the stay is unavailable, propose an alternative.' },
  { title: 'Review settlement', icon: Wallet, photo: 'sunrise', widths: [640, 1280],
    detail: 'Reconcile booking value, commission and transfers with your finance contact. Your partner agreement sets the settlement schedule.' },
] as const;

const questions = [
  ['Which properties can apply?', 'Select Hotels & resorts for a hotel, resort or mountain lodge. Select Homestays & houseboats for a family home, cottage or heritage houseboat. You can review your choice in the application.'],
  ['How much commission will I pay?', 'Your agreement specifies the commission and settlement terms. The earnings calculator can use your percentage to show the estimated deduction. Ask the partner team to confirm the terms before listing.'],
  ['Can I apply with my traveller account?', 'Yes. When you apply while signed in, the form uses your existing contact details. You can check the application in the partner hub. Desk access requires separate authorization.'],
  ['How does my reception team sign in?', 'Use Partner Sign In with an assigned hospitality portal key. Authorized staff can also use their staff account. A reception link in a booking email is specific to that reservation.'],
  ['Do I have to accept every request?', 'No. The reception workflow lets you confirm a stay, offer another room or date, ask for clarification or decline when rooms are unavailable.'],
  ['Will every agent see my private rates?', 'Private terms depend on the agreements you have with your distribution partners. A public listing does not give agents access to your property desk or settlement ledger.'],
] as const;

export function PartnerGuide() {
  const [step, setStep] = useState(0);
  return <>
    <section id="getting-started" className="kc-section crs-guide" aria-labelledby="guide-title">
      <div className="kc-grid kc-wrap">
        <div>
          <h2 id="guide-title">From Listing to <em>Your First Booking.</em></h2>
          <div className="crs-guide-photo" aria-hidden="true">
            <Landscape key={step} name={steps[step].photo} widths={steps[step].widths} sizes="(max-width:767px) 92vw, 40vw"/>
          </div>
        </div>
        <Accordion type="single" value={String(step)} onValueChange={id => setStep(Number(id))} className="crs-timeline">
          {steps.map(({ title, detail, icon: Icon }, i) => <AccordionItem key={title} value={String(i)}>
            <AccordionTrigger>
              <span className="crs-milestone"><Icon size={19} aria-hidden="true"/></span>{title}
            </AccordionTrigger>
            <AccordionContent>{detail}</AccordionContent>
          </AccordionItem>)}
        </Accordion>
      </div>
    </section>
    <section id="questions" className="kc-section kc-wrap kc-grid crs-faq" aria-labelledby="questions-title">
      <div>
        <h2 id="questions-title">Partner <em>FAQs.</em></h2>
        <Link className="kc-link" to="/contact">Speak to the team <ArrowUpRight size={17}/></Link>
      </div>
      <Accordion type="single" collapsible>
        {questions.map(([title, answer]) => <AccordionItem key={title} value={title}>
          <AccordionTrigger>{title}</AccordionTrigger>
          <AccordionContent>{answer}</AccordionContent>
        </AccordionItem>)}
      </Accordion>
    </section>
  </>;
}

export function ClosingInvitation({ access }: { access: PartnerAccess }) {
  return <section id="crs-close" className="kc-section crs-close">
    <Landscape name="dusk" sizes="100vw" widths={[640,1280,1920]}/>
    <div className="kc-wrap">
      <h2>{access.canApply ? <>Welcome the world <em>to your property.</em></> :
        access.authorized ? <>Back to the <em>front desk.</em></> : <>Your property <em>on Kashmir Curators.</em></>}</h2>
      <PartnerLink access={access}/>
    </div>
  </section>;
}
