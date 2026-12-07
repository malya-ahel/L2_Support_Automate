# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: sapphire-tckt-close-v1.2-confirm.spec.js >> Resolve tickets: old violated and non-violated, confirm recent violated with owner
- Location: tests\sapphire-tckt-close-v1.2-confirm.spec.js:1509:1

# Error details

```
Error: Could not find a Next-page control. The list header shows 352 ticket(s), but only 2 row(s) are loaded. Remaining pages were not checked. URL: https://itsmhd.apollohospitals.com/ITSM/viewTicketList.do?isHomePageClick=yes. Screenshot: ticket-next-page-not-found.png
```

# Page snapshot

```yaml
- generic [active] [ref=f9e1]:
  - generic [ref=f9e2]:
    - link "x" [ref=f9e3] [cursor=pointer]:
      - /url: javascript:void(0)
    - generic [ref=f9e6]:
      - generic [ref=f9e7]:
        - heading "Hey, 1236562 !" [level=1] [ref=f9e8]
        - paragraph [ref=f9e9]: Do you want to Sign-In?
      - generic [ref=f9e10]:
        - button "Yes" [ref=f9e11] [cursor=pointer]
        - button "No" [ref=f9e12] [cursor=pointer]
  - generic [ref=f9e14]:
    - list [ref=f9e15]:
      - listitem [ref=f9e16]:
        - link "" [ref=f9e17] [cursor=pointer]:
          - /url: javascript:void(0)
      - listitem [ref=f9e20]:
        - link "J" [ref=f9e21] [cursor=pointer]:
          - /url: javascript:void(0)
      - listitem [ref=f9e24]:
        - link "B" [ref=f9e25] [cursor=pointer]:
          - /url: javascript:void(0)
      - listitem [ref=f9e28]:
        - link "C" [ref=f9e29] [cursor=pointer]:
          - /url: javascript:void(0)
      - listitem [ref=f9e32]:
        - link "D" [ref=f9e33] [cursor=pointer]:
          - /url: javascript:void(0)
      - listitem [ref=f9e36]:
        - link "F" [ref=f9e37] [cursor=pointer]:
          - /url: javascript:void(0)
      - listitem [ref=f9e40]:
        - link "I" [ref=f9e41] [cursor=pointer]:
          - /url: javascript:void(0)
      - listitem [ref=f9e44]:
        - link "" [ref=f9e45] [cursor=pointer]:
          - /url: javascript:void(0)
    - link "Pin Panel" [ref=f9e49] [cursor=pointer]:
      - /url: javascript:void(0)
  - link "Filter" [ref=f9e51] [cursor=pointer]:
    - /url: javascript:void(0)
  - banner [ref=f9e53]:
    - generic [ref=f9e54]:
      - link "Sapphire" [ref=f9e56] [cursor=pointer]:
        - /url: viewTicketList.do
      - generic [ref=f9e58]:
        - link [ref=f9e59] [cursor=pointer]:
          - /url: javascript:void(0)
        - textbox "Tell me, your request/incident" [ref=f9e60]
      - generic [ref=f9e61]:
        - generic [ref=f9e62]:
          - navigation:
            - list:
              - listitem [ref=f9e63]:
                - link [ref=f9e64] [cursor=pointer]:
                  - /url: "#"
                  - text: Create New
                  - strong [ref=f9e65]: +
              - listitem
              - listitem
        - link [ref=f9e67] [cursor=pointer]:
          - /url: javascript:void(0)
  - text: X
  - generic:
    - list [ref=f9e71]:
      - listbox [ref=f9e74]:
        - option "Refresh" [ref=f9e75] [cursor=pointer]
        - option "IT Helpdesk +" [ref=f9e76]:
          - listitem "IT Helpdesk" [ref=f9e77]:
            - strong [ref=f9e80] [cursor=pointer]: +
    - generic [ref=f9e82]:
      - generic:
        - generic:
          - generic:
            - generic [ref=f9e83]:
              - heading "352 Ticket(s) in My Queue" [level=2] [ref=f9e85]:
                - text: 352 Ticket(s) in
                - generic [ref=f9e86] [cursor=pointer]: My Queue
              - generic [ref=f9e88] [cursor=pointer]:
                - generic [ref=f9e89]: "Applied Filter:"
                - generic [ref=f9e90]: My Open Request
              - generic [ref=f9e91]:
                - link [ref=f9e92] [cursor=pointer]:
                  - /url: javascript:void(0)
                - link [ref=f9e93] [cursor=pointer]:
                  - /url: javascript:void(0)
                - link [ref=f9e94] [cursor=pointer]:
                  - /url: javascript:void(0)
            - generic [ref=f9e95]:
              - link [ref=f9e98] [cursor=pointer]:
                - /url: javascript:void(0)
              - link [ref=f9e99] [cursor=pointer]:
                - /url: javascript:void(0)
              - link [ref=f9e100] [cursor=pointer]:
                - /url: javascript:void(0)
              - link [ref=f9e101] [cursor=pointer]:
                - /url: javascript:void(0)
              - link [ref=f9e102] [cursor=pointer]:
                - /url: javascript:void(0)
            - generic [ref=f9e103]:
              - textbox "Search..." [ref=f9e104]
              - link "Search" [ref=f9e105] [cursor=pointer]:
                - /url: javascript:void(0)
            - generic [ref=f9e106]:
              - generic [ref=f9e107]:
                - link "Advanced Filter" [ref=f9e108] [cursor=pointer]:
                  - /url: javascript:void(0)
                - generic [ref=f9e109]:
                  - textbox "Create New Filter" [ref=f9e110]: My Open Request
                  - generic [ref=f9e111]:
                    - generic "Public" [ref=f9e113]:
                      - generic "Private" [ref=f9e114]
                    - link "Create Filter" [ref=f9e115] [cursor=pointer]:
                      - /url: javascript:void(0)
                - generic:
                  - generic:
                    - link "Apply":
                      - /url: javascript:void(0)
              - generic [ref=f9e117]:
                - generic [ref=f9e119]:
                  - list [ref=f9e120]:
                    - link [ref=f9e121] [cursor=pointer]:
                      - /url: javascript:void(0)
                    - listitem [ref=f9e122]:
                      - radio "All" [checked] [ref=f9e123] [cursor=pointer]
                      - generic [ref=f9e124] [cursor=pointer]: All
                  - generic [ref=f9e127]:
                    - generic [ref=f9e128] [cursor=pointer]: Service
                    - listbox "Service" [ref=f9e129]:
                      - option "ALL" [selected] [ref=f9e130]
                      - option "Care Suite Persona" [ref=f9e131]
                      - option "Cloud" [ref=f9e132]
                      - option "Communication" [ref=f9e133]
                      - option "Database" [ref=f9e134]
                      - option "Employee Lifecycle Management" [ref=f9e135]
                      - option "Hardware" [ref=f9e136]
                      - option "Human Capital Management" [ref=f9e137]
                      - option "Hyperion FCCS" [ref=f9e138]
                      - option "IT Operational Activity" [ref=f9e139]
                      - option "IT Security Activity" [ref=f9e140]
                      - option "IT SOC Operations" [ref=f9e141]
                      - option "Maintenance" [ref=f9e142]
                      - option "Network" [ref=f9e143]
                      - option "OPS Command Center" [ref=f9e144]
                      - option "Payment Gateway" [ref=f9e145]
                      - option "Printer" [ref=f9e146]
                      - option "Security Incident" [ref=f9e147]
                      - option "Server" [ref=f9e148]
                      - option "Software" [ref=f9e149]
                      - option "Storage" [ref=f9e150]
                      - option "Tariff management" [ref=f9e151]
                      - option "VOB Onboarding" [ref=f9e152]
                    - button "ALL" [ref=f9e154] [cursor=pointer]
                  - generic [ref=f9e157]:
                    - generic [ref=f9e158] [cursor=pointer]: Category
                    - listbox "Category" [ref=f9e159]:
                      - option "ALL" [selected] [ref=f9e160]
                      - group [ref=f9e161]:
                        - option "1066 Agent Workdesk 77" [ref=f9e162]
                        - option "AAA Tool 77" [ref=f9e163]
                        - option "AD & DNS 76" [ref=f9e164]
                        - option "Admission 77" [ref=f9e165]
                        - option "Agreement Creation 77" [ref=f9e166]
                        - option "Ahc 77" [ref=f9e167]
                        - option "AHC New UIUX 77" [ref=f9e168]
                        - option "All in one desktop 78" [ref=f9e169]
                        - option "All in one printer 79" [ref=f9e170]
                        - option "Allied charges - MRD/Nutrition/Nursing/Monitoring 169" [ref=f9e171]
                        - option "Ambulatory care 77" [ref=f9e172]
                        - option "Application 77" [ref=f9e173]
                        - option "Asset Theft 88" [ref=f9e174]
                        - option "ATAWA 77" [ref=f9e175]
                        - option "Audit queries 77" [ref=f9e176]
                        - option "Barcode printer 79" [ref=f9e177]
                        - option "Barcode scanner 78" [ref=f9e178]
                        - option "Bed Category 169" [ref=f9e179]
                        - option "Billing 77" [ref=f9e180]
                        - option "Card Printer 79" [ref=f9e181]
                        - option "Clinical AI 77" [ref=f9e182]
                        - option "Color laser jet 79" [ref=f9e183]
                        - option "Compliance form 144" [ref=f9e184]
                        - option "Computer 78" [ref=f9e185]
                        - option "Conference calls - audio calls 80" [ref=f9e186]
                        - option "Conference calls - video calls 80" [ref=f9e187]
                        - option "CSP Master Data 81" [ref=f9e188]
                        - option "Dashboards 194" [ref=f9e189]
                        - option "Database activity 82" [ref=f9e190]
                        - option "Day care 77" [ref=f9e191]
                        - option "Desktop 144" [ref=f9e192]
                        - option "Dietary f&b 77" [ref=f9e193]
                        - option "Digital dietitian 77" [ref=f9e194]
                        - option "Digital emar 77" [ref=f9e195]
                        - option "Digital ip 77" [ref=f9e196]
                        - option "Digital nursing 77" [ref=f9e197]
                        - option "Digital op 77" [ref=f9e198]
                        - option "Dot matrix 79" [ref=f9e199]
                        - option "Dvd 78" [ref=f9e200]
                        - option "Dynamic forrms 77" [ref=f9e201]
                        - option "E-mail 80" [ref=f9e202]
                        - option "Email To Ticket 192" [ref=f9e203]
                        - option "Employee Offboarding 141" [ref=f9e204]
                        - option "Employee Onboarding 141" [ref=f9e205]
                        - option "Endpoint Security 88" [ref=f9e206]
                        - option "Enterprise Scheduler 77" [ref=f9e207]
                        - option "Equipment/OT - Logic based charges 169" [ref=f9e208]
                        - option "ERP - Oracle Fusion Cloud 77" [ref=f9e209]
                        - option "ERP -Oracle Fusion Projects 77" [ref=f9e210]
                        - option "FACTS 166" [ref=f9e211]
                        - option "Feasibility 83" [ref=f9e212]
                        - option "Firewall 83" [ref=f9e213]
                        - option "Follow Up With Accounts And Purchase Team 144" [ref=f9e214]
                        - option "General 81" [ref=f9e215]
                        - option "General FCCS 84" [ref=f9e216]
                        - option "Happay 144" [ref=f9e217]
                        - option "Hard disk 78" [ref=f9e218]
                        - option "Hr 77" [ref=f9e219]
                        - option "I-pad 78" [ref=f9e220]
                        - option "IIS 76" [ref=f9e221]
                        - option "Ink jet 79" [ref=f9e222]
                        - option "Inter Office Note (Ion) 144" [ref=f9e223]
                        - option "Internet 78" [ref=f9e224]
                        - option "Ip phone 80" [ref=f9e225]
                        - option "IP Tariff 169" [ref=f9e226]
                        - option "IT Security 193" [ref=f9e227]
                        - option "Items Request 144" [ref=f9e228]
                        - option "Keyboard 78" [ref=f9e229]
                        - option "KRONOS 85" [ref=f9e230]
                        - option "Lab 77" [ref=f9e231]
                        - option "Lable printer 79" [ref=f9e232]
                        - option "Lan 83" [ref=f9e233]
                        - option "Laptop 78" [ref=f9e234]
                        - option "Laser jet 79" [ref=f9e235]
                        - option "Lhk 77" [ref=f9e236]
                        - option "Lights 166" [ref=f9e237]
                        - option "Link Commissioning 83" [ref=f9e238]
                        - option "LINUX AND UNIX 76" [ref=f9e239]
                        - option "Materials mgmt. 77" [ref=f9e240]
                        - option "Microsoft Azure 86" [ref=f9e241]
                        - option "Mnm 77" [ref=f9e242]
                        - option "Monitor 78" [ref=f9e243]
                        - option "Monitoring Tickets 83" [ref=f9e244]
                        - option "Mother board 78" [ref=f9e245]
                        - option "Mouse 78" [ref=f9e246]
                        - option "Ms office 78" [ref=f9e247]
                        - option "MS Teams 78" [ref=f9e248]
                        - option "My Apollo 144" [ref=f9e249]
                        - option "My Tasks App 194" [ref=f9e250]
                        - option "New initiative 77" [ref=f9e251]
                        - option "Newgen 77" [ref=f9e252]
                        - option "Non-PO-Vendor 170" [ref=f9e253]
                        - option "Official Document Prepration 144" [ref=f9e254]
                        - option "Op billing 77" [ref=f9e255]
                        - option "OP Booking Clerk 81" [ref=f9e256]
                        - option "OP Consultant 81" [ref=f9e257]
                        - option "OP Nurse 81" [ref=f9e258]
                        - option "Op services 77" [ref=f9e259]
                    - button "ALL" [ref=f9e261] [cursor=pointer]
                  - generic [ref=f9e264]:
                    - generic [ref=f9e265] [cursor=pointer]: Sub Category
                    - listbox "Sub Category" [ref=f9e266]:
                      - option "ALL" [selected] [ref=f9e267]
                      - group [ref=f9e268]:
                        - option "1066 Agent Workdesk 77" [ref=f9e269]
                        - option "AAA Tool 77" [ref=f9e270]
                        - option "AD & DNS 76" [ref=f9e271]
                        - option "Admission 77" [ref=f9e272]
                        - option "Agreement Creation 77" [ref=f9e273]
                        - option "Ahc 77" [ref=f9e274]
                        - option "AHC New UIUX 77" [ref=f9e275]
                        - option "All in one desktop 78" [ref=f9e276]
                        - option "All in one printer 79" [ref=f9e277]
                        - option "Allied charges - MRD/Nutrition/Nursing/Monitoring 169" [ref=f9e278]
                        - option "Ambulatory care 77" [ref=f9e279]
                        - option "Application 77" [ref=f9e280]
                        - option "Asset Theft 88" [ref=f9e281]
                        - option "ATAWA 77" [ref=f9e282]
                        - option "Audit queries 77" [ref=f9e283]
                        - option "Barcode printer 79" [ref=f9e284]
                        - option "Barcode scanner 78" [ref=f9e285]
                        - option "Bed Category 169" [ref=f9e286]
                        - option "Billing 77" [ref=f9e287]
                        - option "Card Printer 79" [ref=f9e288]
                        - option "Clinical AI 77" [ref=f9e289]
                        - option "Color laser jet 79" [ref=f9e290]
                        - option "Compliance form 144" [ref=f9e291]
                        - option "Computer 78" [ref=f9e292]
                        - option "Conference calls - audio calls 80" [ref=f9e293]
                        - option "Conference calls - video calls 80" [ref=f9e294]
                        - option "CSP Master Data 81" [ref=f9e295]
                        - option "Dashboards 194" [ref=f9e296]
                        - option "Database activity 82" [ref=f9e297]
                        - option "Day care 77" [ref=f9e298]
                        - option "Desktop 144" [ref=f9e299]
                        - option "Dietary f&b 77" [ref=f9e300]
                        - option "Digital dietitian 77" [ref=f9e301]
                        - option "Digital emar 77" [ref=f9e302]
                        - option "Digital ip 77" [ref=f9e303]
                        - option "Digital nursing 77" [ref=f9e304]
                        - option "Digital op 77" [ref=f9e305]
                        - option "Dot matrix 79" [ref=f9e306]
                        - option "Dvd 78" [ref=f9e307]
                        - option "Dynamic forrms 77" [ref=f9e308]
                        - option "E-mail 80" [ref=f9e309]
                        - option "Email To Ticket 192" [ref=f9e310]
                        - option "Employee Offboarding 141" [ref=f9e311]
                        - option "Employee Onboarding 141" [ref=f9e312]
                        - option "Endpoint Security 88" [ref=f9e313]
                        - option "Enterprise Scheduler 77" [ref=f9e314]
                        - option "Equipment/OT - Logic based charges 169" [ref=f9e315]
                        - option "ERP - Oracle Fusion Cloud 77" [ref=f9e316]
                        - option "ERP -Oracle Fusion Projects 77" [ref=f9e317]
                        - option "FACTS 166" [ref=f9e318]
                        - option "Feasibility 83" [ref=f9e319]
                        - option "Firewall 83" [ref=f9e320]
                        - option "Follow Up With Accounts And Purchase Team 144" [ref=f9e321]
                        - option "General 81" [ref=f9e322]
                        - option "General FCCS 84" [ref=f9e323]
                        - option "Happay 144" [ref=f9e324]
                        - option "Hard disk 78" [ref=f9e325]
                        - option "Hr 77" [ref=f9e326]
                        - option "I-pad 78" [ref=f9e327]
                        - option "IIS 76" [ref=f9e328]
                        - option "Ink jet 79" [ref=f9e329]
                        - option "Inter Office Note (Ion) 144" [ref=f9e330]
                        - option "Internet 78" [ref=f9e331]
                        - option "Ip phone 80" [ref=f9e332]
                        - option "IP Tariff 169" [ref=f9e333]
                        - option "IT Security 193" [ref=f9e334]
                        - option "Items Request 144" [ref=f9e335]
                        - option "Keyboard 78" [ref=f9e336]
                        - option "KRONOS 85" [ref=f9e337]
                        - option "Lab 77" [ref=f9e338]
                        - option "Lable printer 79" [ref=f9e339]
                        - option "Lan 83" [ref=f9e340]
                        - option "Laptop 78" [ref=f9e341]
                        - option "Laser jet 79" [ref=f9e342]
                        - option "Lhk 77" [ref=f9e343]
                        - option "Lights 166" [ref=f9e344]
                        - option "Link Commissioning 83" [ref=f9e345]
                        - option "LINUX AND UNIX 76" [ref=f9e346]
                        - option "Materials mgmt. 77" [ref=f9e347]
                        - option "Microsoft Azure 86" [ref=f9e348]
                        - option "Mnm 77" [ref=f9e349]
                        - option "Monitor 78" [ref=f9e350]
                        - option "Monitoring Tickets 83" [ref=f9e351]
                        - option "Mother board 78" [ref=f9e352]
                        - option "Mouse 78" [ref=f9e353]
                        - option "Ms office 78" [ref=f9e354]
                        - option "MS Teams 78" [ref=f9e355]
                        - option "My Apollo 144" [ref=f9e356]
                        - option "My Tasks App 194" [ref=f9e357]
                        - option "New initiative 77" [ref=f9e358]
                        - option "Newgen 77" [ref=f9e359]
                        - option "Non-PO-Vendor 170" [ref=f9e360]
                        - option "Official Document Prepration 144" [ref=f9e361]
                        - option "Op billing 77" [ref=f9e362]
                        - option "OP Booking Clerk 81" [ref=f9e363]
                        - option "OP Consultant 81" [ref=f9e364]
                        - option "OP Nurse 81" [ref=f9e365]
                        - option "Op services 77" [ref=f9e366]
                    - button "ALL" [ref=f9e368] [cursor=pointer]
                  - generic [ref=f9e371]:
                    - generic [ref=f9e372] [cursor=pointer]: Status
                    - listbox "Status" [ref=f9e373]:
                      - option "ALL" [selected] [ref=f9e374]
                      - option "Approved" [ref=f9e375]
                      - option "Assign To Group" [ref=f9e376]
                      - option "Assign to L2" [ref=f9e377]
                      - option "Assign to RCM L2" [ref=f9e378]
                      - option "Assign to RCM L3" [ref=f9e379]
                      - option "Assign To Tech Work Stream" [ref=f9e380]
                      - option "Backend Resolved" [ref=f9e381]
                      - option "Close" [ref=f9e382]
                      - option "IT Approved" [ref=f9e383]
                      - option "IT HD Data" [ref=f9e384]
                      - option "IT Rejected" [ref=f9e385]
                      - option "New" [ref=f9e386]
                      - option "Printer Status Update" [ref=f9e387]
                      - option "Re-Open" [ref=f9e388]
                      - option "Received from 3rd Party" [ref=f9e389]
                      - option "Received Information" [ref=f9e390]
                      - option "Rejected" [ref=f9e391]
                      - option "Resolved" [ref=f9e392]
                      - option "Resolved by RCM L2" [ref=f9e393]
                      - option "Resolved by RCM L3" [ref=f9e394]
                      - option "SOC Assign" [ref=f9e395]
                      - option "Waiting for 3rd party" [ref=f9e396]
                      - option "Waiting For Approval" [ref=f9e397]
                      - option "Waiting for Information" [ref=f9e398]
                      - option "Waiting For IT Approval" [ref=f9e399]
                      - option "Work in Progress" [ref=f9e400]
                    - button "ALL" [ref=f9e402] [cursor=pointer]
                  - generic [ref=f9e405]:
                    - generic [ref=f9e406] [cursor=pointer]: SLA
                    - listbox "SLA" [ref=f9e407]:
                      - option "ALL" [selected] [ref=f9e408]
                      - option "Resolution - Business Urgency SLA" [ref=f9e409]
                      - option "Resolution - Business Urgency SLA_Clinical AI - Incident" [ref=f9e410]
                      - option "Resolution - Critical SLA - Incident" [ref=f9e411]
                      - option "Resolution - Critical SLA - SR" [ref=f9e412]
                      - option "Resolution - Critical SLA_Clinical AI - Incident" [ref=f9e413]
                      - option "Resolution - High SLA - Incident" [ref=f9e414]
                      - option "Resolution - High SLA - SR" [ref=f9e415]
                      - option "Resolution - High SLA_Clinical AI - Incident" [ref=f9e416]
                      - option "Resolution - Low SLA - Incident" [ref=f9e417]
                      - option "Resolution - Low SLA - SR" [ref=f9e418]
                      - option "Resolution - Low SLA_Clinical AI - Incident" [ref=f9e419]
                      - option "Resolution - Normal SLA - Incident" [ref=f9e420]
                      - option "Resolution - Normal SLA - SR" [ref=f9e421]
                      - option "Resolution - Normal SLA_Clinical AI - Incident" [ref=f9e422]
                      - option "Resolution SLA 1 Day - Newgen" [ref=f9e423]
                      - option "Resolution SLA 2 Days - Newgen" [ref=f9e424]
                      - option "Resolution SLA 3 Days - Newgen" [ref=f9e425]
                      - option "Resolution SLA 4 Days - Newgen" [ref=f9e426]
                      - option "Resolution SLA_High" [ref=f9e427]
                      - option "Resolution SLA_Low" [ref=f9e428]
                      - option "Resolution SLA_Medium" [ref=f9e429]
                      - option "Response SLA - Newgen" [ref=f9e430]
                      - option "Response SLA_Clinical AI" [ref=f9e431]
                      - option "Response SLA_High_Medium_Low" [ref=f9e432]
                      - option "Response SLA_Normal" [ref=f9e433]
                    - button "ALL" [ref=f9e435] [cursor=pointer]
                  - generic [ref=f9e438]:
                    - generic [ref=f9e439] [cursor=pointer]: List By
                    - combobox [ref=f9e440]:
                      - option "Modification Time" [selected]
                      - option "Submit Time"
                      - option "Expected Closure Time"
                    - button "Modification Time" [ref=f9e442] [cursor=pointer]
                  - generic [ref=f9e445]:
                    - generic [ref=f9e446] [cursor=pointer]: Modification Time
                    - combobox "Modification Time" [ref=f9e447]:
                      - option "ALL" [selected]
                      - option "Current Value"
                      - option "Last 1 Hour"
                      - option "Last 3 Hours"
                      - option "Last 6 Hours"
                      - option "Last 12 Hours"
                      - option "Today"
                      - option "Last Day"
                      - option "Last 2 Days"
                      - option "Last 3 Days"
                      - option "Last 15 Days"
                      - option "Last 30 Days"
                      - option "Current Week"
                      - option "Last Week"
                      - option "Current Month"
                      - option "Last Month"
                      - option "Last 3 Months"
                      - option "Last 6 Months"
                      - option "Last Year"
                      - option "Last 90 Days"
                      - option "Custom"
                    - button "ALL" [ref=f9e449] [cursor=pointer]
                  - generic [ref=f9e452]:
                    - generic [ref=f9e453] [cursor=pointer]: Filter By
                    - listbox "Filter By" [ref=f9e454]:
                      - option "ALL" [selected] [ref=f9e455]
                      - option "Submitted by me" [ref=f9e456]
                      - option "Assigned to me" [ref=f9e457]
                      - option "Waiting for my approval" [ref=f9e458]
                      - option "Submitted for Others" [ref=f9e459]
                    - button "ALL" [ref=f9e461] [cursor=pointer]
                - generic [ref=f9e465] [cursor=pointer]
        - list:
          - listitem [ref=f9e466]:
            - generic [ref=f9e467]:
              - generic [ref=f9e470]:
                - strong
                - generic "Bookmark" [ref=f9e471] [cursor=pointer]
                - generic "INC-12-26-02387" [ref=f9e472] [cursor=pointer]
                - heading "Death summary issue" [level=3] [ref=f9e473]
                - list [ref=f9e474]:
                  - listitem [ref=f9e475]:
                    - generic [ref=f9e476]: L1
                    - generic [ref=f9e479]:
                      - text: Submitted By
                      - strong [ref=f9e480]: Lavan Kumar - 1385416
                  - listitem [ref=f9e481]:
                    - text: Last Updated
                    - strong [ref=f9e482]: 1 Hours ago
                  - listitem [ref=f9e483]:
                    - text: Submitted Time
                    - strong [ref=f9e484]: 2026-12-07 10:18:52
                  - listitem [ref=f9e485]:
                    - text: Priority
                    - strong [ref=f9e486]: Low
                - link [ref=f9e490] [cursor=pointer]:
                  - /url: javascript:void(0)
                  - generic [ref=f9e491]:
                    - text: "Submit as:"
                    - strong [ref=f9e492]: Assign To Tech Work Stream
              - generic [ref=f9e495]:
                - generic [ref=f9e496] [cursor=pointer]
                - paragraph [ref=f9e497]:
                  - strong [ref=f9e498]: "Status:"
                  - strong [ref=f9e500]: Work in Progress
                - paragraph [ref=f9e502]:
                  - strong [ref=f9e503]: "SLA Status:"
                  - generic [ref=f9e504]: Not Violated
                - generic [ref=f9e505]:
                  - img "Human Picture" [ref=f9e507] [cursor=pointer]
                  - generic [ref=f9e509]: Supported by
                  - generic "Satyabrata Mohapatro - 1236562" [ref=f9e510]
          - listitem [ref=f9e511]:
            - generic [ref=f9e512]:
              - generic [ref=f9e515]:
                - strong
                - generic "Bookmark" [ref=f9e516] [cursor=pointer]
                - generic "SR-12-26-05331" [ref=f9e517] [cursor=pointer]
                - heading "Report Generation" [level=3] [ref=f9e518]
                - list [ref=f9e519]:
                  - listitem [ref=f9e520]:
                    - generic [ref=f9e521]: S1
                    - generic [ref=f9e524]:
                      - text: Submitted By
                      - strong [ref=f9e525]: Sanjay H V - 1237238
                  - listitem [ref=f9e526]:
                    - text: Last Updated
                    - strong [ref=f9e527]: 1 Day & 18 Hours ago
                  - listitem [ref=f9e528]:
                    - text: Submitted Time
                    - strong [ref=f9e529]: 2026-12-05 16:14:15
                  - listitem [ref=f9e530]:
                    - text: Priority
                    - strong [ref=f9e531]: Low
                - link [ref=f9e535] [cursor=pointer]:
                  - /url: javascript:void(0)
                  - generic [ref=f9e536]:
                    - text: "Submit as:"
                    - strong [ref=f9e537]: Assign To Tech Work Stream
              - generic [ref=f9e540]:
                - generic [ref=f9e541] [cursor=pointer]
                - paragraph [ref=f9e542]:
                  - strong [ref=f9e543]: "Status:"
                  - strong [ref=f9e545]: Work in Progress
                - paragraph [ref=f9e547]:
                  - strong [ref=f9e548]: "SLA Status:"
                  - generic [ref=f9e549]: Not Violated
                - generic [ref=f9e550]:
                  - img "Human Picture" [ref=f9e552] [cursor=pointer]
                  - generic [ref=f9e554]: Supported by
                  - generic "Satyabrata Mohapatro - 1236562" [ref=f9e555]
  - textbox [ref=f9e556]
```

# Test source

```ts
  59  | 
  60  | // The Resolved option in the "Submit as:" dropdown
  61  | const RESOLVED_LINK = 'a.changeMulltiState[title="Resolved"][data-stateid="54"]';
  62  | 
  63  | // Serial, and no retries: a retry would repeat closes that already happened
  64  | test.describe.configure({ mode: 'serial', retries: 0 });
  65  | 
  66  | // Start with a full-size window (the same layout you get after maximize)
  67  | test.use({ viewport: { width: 1920, height: 1080 } });
  68  | 
  69  | /** Thrown when a ticket can't be acted on (for example, no Submit control). The run continues. */
  70  | class SkipTicket extends Error {}
  71  | 
  72  | /** True only for a real "Violated" SLA, not "Not Violated". */
  73  | function isViolated(text) {
  74  |   return /\bviolated\b/i.test(text.replace(/not\s+violated/gi, ''));
  75  | }
  76  | 
  77  | /** True only when the row explicitly identifies the SLA as "Not Violated". */
  78  | function isNotViolated(text) {
  79  |   return /\bnot\s+violated\b/i.test(text);
  80  | }
  81  | 
  82  | /**
  83  |  * Finds the first visible match for `build` in the main page or any frame.
  84  |  * Polls until found or the timeout expires. Returns { scope, loc } or null.
  85  |  * `build` receives a Page or Frame and must return a Locator.
  86  |  */
  87  | async function findVisible(page, build, timeout = 10000) {
  88  |   const deadline = Date.now() + timeout;
  89  |   while (true) {
  90  |     for (const scope of page.frames()) {
  91  |       const loc = build(scope).filter({ visible: true }).first();
  92  |       if (await loc.isVisible().catch(() => false)) {
  93  |         return { scope, loc };
  94  |       }
  95  |     }
  96  |     if (Date.now() >= deadline) return null;
  97  |     await page.waitForTimeout(250);
  98  |   }
  99  | }
  100 | 
  101 | /**
  102 |  * Clicks an element by scrolling it into view and calling click() on it directly.
  103 |  * Used where Playwright's normal click waits on "outside of the viewport".
  104 |  */
  105 | async function clickByScript(loc) {
  106 |   await loc.evaluate(el => {
  107 |     el.scrollIntoView({ block: 'center', inline: 'center' });
  108 |     el.click();
  109 |   });
  110 | }
  111 | 
  112 | /**
  113 |  * True only when the sign-in prompt text is visible inside the window and is the
  114 |  * topmost element at its centre. Hidden or off-screen text returns false.
  115 |  */
  116 | async function signInPromptOnScreen(page) {
  117 |   return page.evaluate(() => {
  118 |     const re = /Do you want to Sign-In/i;
  119 |     const vw = window.innerWidth;
  120 |     const vh = window.innerHeight;
  121 |     const els = Array.from(document.querySelectorAll('body *')).filter(el =>
  122 |       el.children.length === 0 && re.test(el.textContent || ''));
  123 |     return els.some(el => {
  124 |       const st = getComputedStyle(el);
  125 |       if (st.visibility === 'hidden' || st.display === 'none' || parseFloat(st.opacity) === 0) return false;
  126 |       const r = el.getBoundingClientRect();
  127 |       if (r.width === 0 || r.height === 0) return false;
  128 |       if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) return false;
  129 |       const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  130 |       return !!hit && (hit === el || el.contains(hit) || hit.contains(el));
  131 |     });
  132 |   }).catch(() => false);
  133 | }
  134 | 
  135 | /**
  136 |  * ITSM loads many resources. Wait for the network to go quiet. If the menu still
  137 |  * doesn't appear, do what a maximize/restore does (resize), reload once, and check again.
  138 |  */
  139 | async function waitForAppReady(page) {
  140 |   await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  141 |   const ready = await findVisible(page, s => s.getByText(/Ticket\(s\)\s+in/i), 20000);
  142 |   if (ready) return true;
  143 | 
  144 |   console.log('Page did not finish loading. Resizing the window and reloading once.');
  145 |   await page.setViewportSize({ width: 1919, height: 1000 });
  146 |   await page.waitForTimeout(1000);
  147 |   await page.setViewportSize({ width: 1920, height: 1080 });
  148 |   await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  149 |   await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  150 |   const retry = await findVisible(page, s => s.getByText(/Ticket\(s\)\s+in/i), 20000);
  151 |   if (!retry) console.log('Menu still not visible after reload. Continuing; check the screenshots if a step fails.');
  152 |   return !!retry;
  153 | }
  154 | 
  155 | /** Saves a screenshot and throws a readable error. */
  156 | async function fail(page, name, message) {
  157 |   const file = `${name}.png`;
  158 |   await page.screenshot({ path: file, fullPage: true }).catch(() => {});
> 159 |   throw new Error(`${message} URL: ${page.url()}. Screenshot: ${file}`);
      |         ^ Error: Could not find a Next-page control. The list header shows 352 ticket(s), but only 2 row(s) are loaded. Remaining pages were not checked. URL: https://itsmhd.apollohospitals.com/ITSM/viewTicketList.do?isHomePageClick=yes. Screenshot: ticket-next-page-not-found.png
  160 | }
  161 | 
  162 | /**
  163 |  * Closes the "Already signed in" popup (Ok only, never Sign Out) if it is showing.
  164 |  */
  165 | async function dismissSessionPopup(page) {
  166 |   if (/\/ITSM\/setSessionData\.do/i.test(page.url())) {
  167 |     await fail(page, 'manual-security-verification-required',
  168 |       'The session redirected to Security Details. Complete any required account verification manually before rerunning.');
  169 |   }
  170 | 
  171 |   for (let attempt = 0; attempt < 4; attempt++) {
  172 |     // Count the prompt only when it is actually on screen: inside the window,
  173 |     // visible, and not covered by another element. Hidden text does not count.
  174 |     if (await signInPromptOnScreen(page)) {
  175 |       let confirmed = true;
  176 |       for (let i = 0; i < 2 && confirmed; i++) {
  177 |         await page.waitForTimeout(3000);
  178 |         confirmed = await signInPromptOnScreen(page);
  179 |       }
  180 |       if (confirmed) {
  181 |         await fail(page, 'manual-session-sign-in-required',
  182 |           'A sign-in prompt appeared on screen and stayed there. Complete session verification manually; automation did not choose Yes or No.');
  183 |       }
  184 |       console.log('Sign-in text was not on screen after rechecking. Continuing.');
  185 |     }
  186 | 
  187 |     const popup = await findVisible(page, s => s.getByText(/Already signed in/i), 500);
  188 |     if (!popup) return;
  189 | 
  190 |     console.log('Dismissing the "Already signed in" popup with Ok.');
  191 |     const ok = await findVisible(page, s =>
  192 |       s.getByRole('button', { name: /^\s*ok\s*$/i })
  193 |         .or(s.getByText(/^\s*Ok\s*$/)),
  194 |       3000
  195 |     );
  196 |     if (!ok) {
  197 |       await fail(page, 'already-signed-in-popup',
  198 |         'The "Already signed in" popup appeared, but its Ok button was not found.');
  199 |     }
  200 |     await clickByScript(ok.loc);
  201 |     await page.waitForTimeout(500);
  202 |   }
  203 | 
  204 |   const promptRemains = await findVisible(page,
  205 |     s => s.getByText(/Do you want to Sign-In|Already signed in/i), 1000);
  206 |   if (promptRemains) {
  207 |     await fail(page, 'session-popup-not-dismissed',
  208 |       'The session popup remained visible after repeated attempts to dismiss it.');
  209 |   }
  210 | }
  211 | 
  212 | /** Waits for the application's ticket-list overlay to finish loading. */
  213 | async function waitForTicketListReady(page) {
  214 |   for (const frame of page.frames()) {
  215 |     const loader = frame.locator('#loader');
  216 |     if (!(await loader.count().catch(() => 0))) continue;
  217 | 
  218 |     const hidden = await loader.waitFor({ state: 'hidden', timeout: 15000 })
  219 |       .then(() => true)
  220 |       .catch(() => false);
  221 |     if (!hidden) {
  222 |       await fail(page, 'ticket-list-loading',
  223 |         'The ticket-list loading overlay remained visible; pagination was not attempted.');
  224 |     }
  225 |   }
  226 | }
  227 | 
  228 | /**
  229 |  * Finds one entry per ticket in the list, in whichever frame holds it.
  230 |  * Each entry is limited to that ticket's row.
  231 |  */
  232 | async function getTicketRows(page) {
  233 |   for (const frame of page.frames()) {
  234 |     const texts = await frame.evaluate((reSrc) => {
  235 |       const norm = s => (s || '').replace(/[\u2010-\u2015\u2212]/g, '-');
  236 |       const countIn = el => (norm(el.textContent).match(new RegExp(reSrc, 'gi')) || []).length;
  237 | 
  238 |       document.querySelectorAll('[data-qa-row]')
  239 |         .forEach(e => e.removeAttribute('data-qa-row'));
  240 | 
  241 |       const results = [];
  242 |       const seen = new Set();
  243 | 
  244 |       document.querySelectorAll('body *').forEach(el => {
  245 |         if (!new RegExp(reSrc, 'i').test(norm(el.textContent))) return;
  246 |         if (Array.from(el.children).some(c => countIn(c) > 0)) return;
  247 | 
  248 |         let row = el;
  249 |         while (row.parentElement && countIn(row.parentElement) === 1) {
  250 |           row = row.parentElement;
  251 |         }
  252 |         if (seen.has(row) || row.getClientRects().length === 0) return;
  253 | 
  254 |         seen.add(row);
  255 |         const ticketNo = (norm(el.textContent).match(new RegExp(reSrc, 'i')) || [])[0];
  256 |         row.setAttribute('data-qa-row', String(results.length));
  257 |         results.push({
  258 |           ticketNo,
  259 |           text: norm(row.textContent).replace(/\s+/g, ' ').trim().slice(0, 3000)
```